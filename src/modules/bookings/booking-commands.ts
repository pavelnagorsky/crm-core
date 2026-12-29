import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { AdvisoryLock } from '../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { BillingFacade } from '../billing/billing.facade.js';
import { ClassifiedTraffic } from '../booking-traffic/interfaces/classified-traffic.interface.js';
import { LocationService } from '../location/services/location.service.js';
import { stockOptions } from '../orders/rules/stock-options.rules.js';
import { PromoCodeStatus } from '../pricing/engine/enums/promo-code-status.enum.js';
import { mergePromoCodeResults } from '../pricing/engine/promo-code-merge.js';
import { ManualCreateBookingDto } from './dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from './dto/public-create-booking.dto.js';
import { TrafficSource } from '../booking-traffic/enums/traffic-source.enum.js';
import { BookingChannel } from './enums/booking-channel.enum.js';
import { BookingCreateDraft } from './interfaces/booking-create-draft.interface.js';
import { BookingCreateInput } from './interfaces/booking-create-input.interface.js';
import { BookingCreationRequest } from './interfaces/booking-creation-request.interface.js';
import { BookingWithItems } from './interfaces/booking-with-items.interface.js';
import { ManualCreateOptions } from './interfaces/manual-create-options.interface.js';
import { MemberSeat } from './interfaces/member-seat.interface.js';
import { TrustedBookingGuest } from './interfaces/trusted-booking-guest.interface.js';
import { WaitlistSeat } from './interfaces/waitlist-seat.interface.js';
import { WaitlistStaffEnrollment } from './interfaces/waitlist-staff-enrollment.interface.js';
import { PreparedBookingCreate } from './interfaces/prepared-booking-create.interface.js';
import { PublicBookingRequestContext } from './interfaces/public-booking-request-context.interface.js';
import { ResolvedBookingChannel } from './interfaces/resolved-booking-channel.interface.js';
import { bookingRequestHash } from './rules/booking-request-hash.js';
import {
  manualTraffic,
  recountedServices,
} from './rules/booking-create-request.rules.js';
import { memberBookingRequest } from './rules/member-booking-request.rules.js';
import { manualBookingRequestHash } from './rules/manual-booking-request-hash.js';
import { PublicBookingRateLimiter } from './services/public-booking-rate-limiter.js';
import { BookingCreatePreparation } from './services/write/booking-create-preparation.service.js';
import { BookingPaymentService } from './services/write/booking-payment.service.js';
import { BookingStore } from './services/write/booking-store.service.js';
import { VisitGuards } from './services/write/visit-guards.service.js';

/**
 * Creation of bookings, online and in the cabinet (docs/refactoring-plan.md, F4). The request
 * key is looked up first; services, staff, prices and the client are prepared without a
 * transaction; then a short transaction takes the locks in the CLAUDE.md order, re-checks
 * what the preparation read and writes the booking.
 */
@Injectable()
export class BookingCommands {
  private readonly logger = new Logger(BookingCommands.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly rateLimiter: PublicBookingRateLimiter,
    private readonly locations: LocationService,
    private readonly billing: BillingFacade,
    private readonly preparation: BookingCreatePreparation,
    private readonly guards: VisitGuards,
    private readonly store: BookingStore,
    private readonly bookingPayment: BookingPaymentService,
  ) {}

  /** An online booking; the idempotency key is required (one per booking attempt). */
  async createPublic(
    locationId: string,
    dto: PublicCreateBookingDto,
    attribution: ResolvedBookingChannel,
    traffic: ClassifiedTraffic,
    context: PublicBookingRequestContext = { ip: 'unknown' },
  ): Promise<BookingWithItems> {
    if (!dto.firstName?.trim() || !dto.phone?.trim())
      throw new AppException(
        ErrorCode.BOOKING_CLIENT_CONTACTS_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    await this.assertOnlineBookingOpen(locationId);
    if (!context.trusted)
      await this.rateLimiter.assertAllowed(dto.phone, context.ip);
    const request: BookingCreationRequest = {
      idempotencyKey: dto.idempotencyKey.toLowerCase(),
      creationRequestHash: bookingRequestHash(locationId, dto, attribution),
    };
    // A retry of a booking already made answers without preparing anything again.
    const replay = await this.store.findReplay(locationId, request);
    if (replay) return replay;
    const { booking, created } = await this.prepareAndWrite(
      locationId,
      this.publicInput(dto, attribution, traffic, context),
      request,
    );
    if (created)
      this.logger.log(
        `booking created (public): id=${booking.id} locationId=${locationId} channel=${booking.channel} items=${booking.items.length} bundleId=${booking.bundleId ?? '-'} startAt=${booking.startAt.toISOString()}`,
      );
    return booking;
  }

  /**
   * What `createPublic` would write for a guest of the bot now, or the error it would throw. The total is what they
   * will agree to, so `expectedTotal` is not looked at. The limits of a person are checked only by the booking.
   */
  async draftPublic(
    locationId: string,
    dto: PublicCreateBookingDto,
    attribution: ResolvedBookingChannel,
    traffic: ClassifiedTraffic,
    trusted: TrustedBookingGuest,
  ): Promise<BookingCreateDraft> {
    await this.assertOnlineBookingOpen(locationId);
    return this.draft(locationId, {
      ...this.publicInput(dto, attribution, traffic, {
        ip: 'unknown',
        trusted,
      }),
      isDraft: true,
    });
  }

  /** The id of the booking a request with this key has made. */
  async madeWithKey(
    locationId: string,
    idempotencyKey: string,
  ): Promise<string | null> {
    const booking = await this.store.findByKey(locationId, idempotencyKey);
    return booking && !booking.deletedAt ? booking.id : null;
  }

  /** A booking from the cabinet; the idempotency key is optional. */
  async createManual(
    locationId: string,
    dto: ManualCreateBookingDto,
    actor: AuditActor,
    options: ManualCreateOptions = {
      canOverridePrice: false,
      canAdjustStock: false,
    },
  ): Promise<BookingWithItems> {
    return (await this.createManualOutcome(locationId, dto, actor, options))
      .booking;
  }

  /**
   * `createManual` that also says whether this call made the booking: `created` is false for a repeat of the
   * same idempotency key, also one that waited on the lock while the first call wrote it.
   */
  async createManualOutcome(
    locationId: string,
    dto: ManualCreateBookingDto,
    actor: AuditActor,
    options: ManualCreateOptions,
  ): Promise<{ booking: BookingWithItems; created: boolean }> {
    if (dto.anonymous === true && dto.clientId)
      throw new AppException(
        ErrorCode.BOOKING_CLIENT_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    const request: BookingCreationRequest | null = dto.idempotencyKey
      ? {
          idempotencyKey: dto.idempotencyKey.toLowerCase(),
          creationRequestHash: manualBookingRequestHash(locationId, dto),
        }
      : null;
    const replay = request
      ? await this.store.findReplay(locationId, request)
      : null;
    if (replay) return { booking: replay, created: false };
    // A new booking has no payment to replace.
    const planned = await this.bookingPayment.plan(
      locationId,
      {
        payment: dto.payment,
        confirmAllDraftProducts:
          dto.confirmProducts === true && (dto.products?.length ?? 0) > 0,
        expectedProductTotal: dto.expectedProductTotal,
      },
      false,
    );
    const paymentPlan = planned && {
      ...planned,
      stock: stockOptions(
        dto.adjustMissingStock,
        options.canAdjustStock,
        actor,
      ),
    };
    const { booking, created } = await this.prepareAndWrite(
      locationId,
      this.manualInput(dto, actor, options, paymentPlan),
      request,
    );
    if (created)
      this.logger.log(
        `booking created (manual): id=${booking.id} locationId=${locationId} channel=${booking.channel} items=${booking.items.length} bundleId=${booking.bundleId ?? '-'} actor=${actor.name}`,
      );
    return { booking, created };
  }

  /**
   * What `createManual` would write now, in memory, or the error it would throw: the same preparation and the checks of
   * the transaction without its locks. Nothing is written. Payment and products are not looked at.
   */
  draftManual(
    locationId: string,
    dto: ManualCreateBookingDto,
    actor: AuditActor,
    options: ManualCreateOptions,
  ): Promise<BookingCreateDraft> {
    return this.draft(locationId, this.manualInput(dto, actor, options, null));
  }

  private async draft(
    locationId: string,
    input: BookingCreateInput,
  ): Promise<BookingCreateDraft> {
    const prepared = await this.preparation.prepare(locationId, input);
    await this.guards.checkSeats(this.db, prepared);
    const { startAt, endAt, status, notifyClient, session } = prepared;
    const client = prepared.client.known;
    const { items, promoCode } = prepared.scheduled;
    return {
      locationId,
      client,
      clientEmail: prepared.clientEmailToFill ?? client.email,
      clientPhone: client.phone,
      startAt,
      endAt,
      status,
      notifyClient,
      createdByUserId: input.actor?.id ?? null,
      fromWaitlist: false,
      groupSessionId: session?.id ?? null,
      items,
      total: recountedServices(null, items, null).total,
      promoCode,
    };
  }

  private publicInput(
    dto: PublicCreateBookingDto,
    attribution: ResolvedBookingChannel,
    traffic: ClassifiedTraffic,
    context: PublicBookingRequestContext,
  ): BookingCreateInput {
    return {
      attribution,
      traffic,
      actor: null,
      dto,
      paymentPlan: null,
      canOverridePrice: false,
      ip: context.ip,
      phoneToken: context.phoneToken,
      trusted: context.trusted,
      onInserted: context.onInserted,
    };
  }

  private manualInput(
    dto: ManualCreateBookingDto,
    actor: AuditActor,
    options: ManualCreateOptions,
    paymentPlan: BookingCreateInput['paymentPlan'],
  ): BookingCreateInput {
    return {
      attribution: {
        channel: BookingChannel.MANUAL,
        bookingPageId: null,
        bookingWidgetId: null,
      },
      traffic: manualTraffic(dto),
      actor,
      dto,
      ownStaffId: options.ownStaffId,
      paymentPlan,
      canOverridePrice: options.canOverridePrice,
      ip: 'unknown',
    };
  }

  /**
   * Seats of a permanent member in one session of the series. Made once for the two of them:
   * a repeat answers with the booking it made, also when it was cancelled since.
   */
  async createForMember(
    locationId: string,
    seat: MemberSeat,
    actor: AuditActor,
    ownStaffId?: string,
  ): Promise<BookingWithItems> {
    const request = memberBookingRequest(seat.memberId, seat.sessionId);
    const replay = await this.store.findReplay(locationId, request);
    if (replay) return replay;
    const dto = Object.assign(new ManualCreateBookingDto(), {
      groupSessionId: seat.sessionId,
      clientId: seat.clientId,
      partySize: seat.partySize,
      allowOverbook: seat.allowOverbook,
      notifyClient: seat.notifyClient,
    });
    const { booking } = await this.prepareAndWrite(
      locationId,
      {
        attribution: {
          channel: BookingChannel.MANUAL,
          bookingPageId: null,
          bookingWidgetId: null,
        },
        traffic: manualTraffic(dto),
        actor,
        dto,
        ownStaffId,
        seriesMemberId: seat.memberId,
        paymentPlan: null,
        canOverridePrice: false,
        ip: 'unknown',
      },
      request,
    );
    return booking;
  }

  /**
   * A guest of the waitlist booked with the contacts, seats and channel they joined with
   * (docs/companies-groups-tech.md, 8.2): by the system strictly in turn, or by staff. The entry
   * becomes ENROLLED in the same transaction, so nobody is booked twice.
   */
  async createFromWaitlist(
    seat: WaitlistSeat,
    staff: WaitlistStaffEnrollment | null = null,
  ): Promise<BookingWithItems> {
    const { entry } = seat;
    const contacts = {
      groupSessionId: entry.sessionId,
      partySize: entry.seats,
      firstName: entry.firstName,
      lastName: entry.lastName,
      phone: entry.phone,
      ...(entry.email && { email: entry.email }),
    };
    const dto = staff
      ? Object.assign(new ManualCreateBookingDto(), contacts, {
          allowOverbook: staff.allowOverbook,
        })
      : Object.assign(new PublicCreateBookingDto(), contacts);
    const { booking } = await this.prepareAndWrite(
      entry.locationId,
      {
        attribution: {
          channel: entry.channel as BookingChannel,
          bookingPageId: entry.bookingPageId,
          bookingWidgetId: entry.bookingWidgetId,
        },
        traffic: {
          source: entry.trafficSource as TrafficSource,
          detail: entry.trafficSourceDetail,
          touch: null,
        },
        actor: staff?.actor ?? null,
        dto,
        ownStaffId: staff?.ownStaffId,
        waitlist: seat,
        paymentPlan: null,
        canOverridePrice: false,
        ip: 'unknown',
      },
      null,
    );
    this.logger.log(
      `booking created (waitlist): id=${booking.id} entryId=${entry.id} sessionId=${entry.sessionId} status=${booking.status} by=${staff ? staff.actor.name : 'system'}`,
    );
    return booking;
  }

  /**
   * A group session changed between the preparation and its lock: the request is prepared once
   * more by the session as it is now, then 409 GROUP_SESSION_CONCURRENT_UPDATE.
   */
  private async prepareAndWrite(
    locationId: string,
    input: BookingCreateInput,
    request: BookingCreationRequest | null,
  ): Promise<{ booking: BookingWithItems; created: boolean }> {
    const attempt = async () =>
      this.write(await this.preparation.prepare(locationId, input), request);
    try {
      return await attempt();
    } catch (error) {
      if (
        error instanceof AppException &&
        error.errorCode === ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE.code
      )
        return attempt();
      throw error;
    }
  }

  /**
   * The booking transaction. It runs again whole on a deadlock (withTransactionRetry): it reads
   * and writes only the database and keeps its results in its own scope.
   */
  private write(
    prepared: PreparedBookingCreate,
    request: BookingCreationRequest | null,
  ): Promise<{ booking: BookingWithItems; created: boolean }> {
    const { locationId } = prepared;
    return withTransactionRetry('booking.create', () =>
      this.db.$transaction(
        async (tx) => {
          // 1. Request keys: the booking key, then the payment key of the same request.
          if (request) {
            await AdvisoryLock.xact(
              tx,
              'booking-create',
              locationId,
              request.idempotencyKey,
            );
            const replay = await this.store.findReplay(locationId, request, tx);
            if (replay) return { booking: replay, created: false };
          }
          if (prepared.paymentPlan)
            await this.bookingPayment.lockForNewBooking(
              tx,
              locationId,
              prepared.paymentPlan,
            );
          await this.locations.lockActive(tx, locationId);
          // 2-5. Promotions, abonements, staff-day slots ("any staff" picked again if taken).
          const team = await this.guards.holdTeam(tx, prepared);
          // 6. The phone of an online request, once the visit is known to be possible.
          const admission = prepared.admitPhone
            ? await prepared.admitPhone(tx)
            : null;
          const client = await this.guards.resolveClient(tx, prepared);
          await this.guards.assertNewToSession(tx, prepared, client.id);
          const promoCode = mergePromoCodeResults(
            team.scheduled.promoCode,
            prepared.productPromoCode,
          );
          // 7-10. The booking, its sale, products and payment.
          const booking = await this.store.insert(tx, {
            prepared,
            client,
            items: team.items,
            session: team.session,
            admission,
            promoCode:
              promoCode?.status === PromoCodeStatus.APPLIED
                ? promoCode.code
                : null,
            request,
          });
          await this.guards.leaveWaitlist(tx, prepared, booking.id);
          await prepared.onInserted?.(
            { id: booking.id, brandId: prepared.brandId },
            tx,
          );
          return { booking, created: true };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5_000,
          timeout: 30_000,
        },
      ),
    );
  }

  /** Plan section 6.2: a blocked brand keeps its page, but takes no online bookings. */
  async assertOnlineBookingOpen(locationId: string): Promise<void> {
    const { brandId } = await this.locations.getBookingSettings(locationId);
    if (!(await this.billing.isOnlineBookingOpen(brandId)))
      throw new AppException(
        ErrorCode.ONLINE_BOOKING_UNAVAILABLE,
        HttpStatus.FORBIDDEN,
      );
  }
}
