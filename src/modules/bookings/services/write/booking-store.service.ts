import { HttpStatus, Injectable } from '@nestjs/common';
import { BrandCounterKind, Prisma } from '@prisma/client';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { BrandCounterService } from '../../../brand/counters/brand-counter.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { GroupSeriesFacade } from '../../../group-sessions/group-series.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { BookingEventOrigin } from '../../enums/booking-event-origin.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingCreatedOrigin } from '../../interfaces/booking-created-origin.interface.js';
import { BookingCreationRequest } from '../../interfaces/booking-creation-request.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { partySizeOf } from '../../../calendar/rules/booking-lines.js';
import { NewBookingWrite } from '../../interfaces/new-booking-write.interface.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingPaymentService } from './booking-payment.service.js';
import { BookingStatusStepWriter } from './booking-status-step.writer.js';

/**
 * Writes of a new booking: the idempotency lookup and the booking with its items, its event,
 * the sale of a completed visit, its draft products and its payment, in the caller's
 * transaction.
 */
@Injectable()
export class BookingStore {
  constructor(
    private readonly db: DatabaseService,
    private readonly counters: BrandCounterService,
    private readonly orders: OrdersFacade,
    private readonly bookingPayment: BookingPaymentService,
    private readonly events: BookingEventsService,
    private readonly statusSteps: BookingStatusStepWriter,
    private readonly series: GroupSeriesFacade,
  ) {}

  /**
   * The booking a request key already made: null when none, 409 BOOKING_IDEMPOTENCY_CONFLICT
   * when the key went with another request or its booking was deleted.
   */
  async findReplay(
    locationId: string,
    request: BookingCreationRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<BookingWithItems | null> {
    const existing = await (tx ?? this.db).booking.findUnique({
      where: {
        locationId_idempotencyKey: {
          locationId,
          idempotencyKey: request.idempotencyKey,
        },
      },
      include: bookingWithItemsInclude,
    });
    if (!existing) return null;
    if (
      existing.creationRequestHash !== request.creationRequestHash ||
      existing.deletedAt
    )
      throw new AppException(
        ErrorCode.BOOKING_IDEMPOTENCY_CONFLICT,
        HttpStatus.CONFLICT,
      );
    return existing;
  }

  /** The booking made with the key, whatever the request was; a deleted one too. */
  findByKey(
    locationId: string,
    idempotencyKey: string,
  ): Promise<BookingWithItems | null> {
    return this.db.booking.findUnique({
      where: {
        locationId_idempotencyKey: { locationId, idempotencyKey },
      },
      include: bookingWithItemsInclude,
    });
  }

  async insert(
    tx: Prisma.TransactionClient,
    write: NewBookingWrite,
  ): Promise<BookingWithItems> {
    const { prepared, client, items, admission, request, session } = write;
    const { locationId, attribution, traffic, actor } = prepared;
    const status = admission?.unverified
      ? BookingStatus.PENDING
      : prepared.status;
    const number = await this.counters.nextForLocation(
      tx,
      locationId,
      BrandCounterKind.BOOKING,
    );
    const booking = await tx.booking.create({
      data: {
        number,
        locationId,
        clientId: client.id,
        startAt: prepared.startAt,
        endAt: prepared.endAt,
        partySize: partySizeOf(items),
        bundleId: prepared.bundleId,
        groupSessionId: session?.id ?? null,
        groupSessionVersion: session?.version ?? null,
        fromWaitlist: prepared.waitlist !== null,
        status,
        channel: attribution.channel,
        trafficSource: traffic.source,
        trafficSourceDetail: traffic.detail,
        referredById: traffic.referredById ?? null,
        // Written once with an online booking: the evidence behind its source.
        trafficTouch: traffic.touch ? { create: traffic.touch } : undefined,
        isCustomTime: prepared.isCustomTime,
        notifyClient: prepared.notifyClient,
        bookingPageId: attribution.bookingPageId,
        bookingWidgetId: attribution.bookingWidgetId,
        clientBotId: attribution.clientBotId ?? null,
        clientFirstName: client.firstName,
        clientLastName: client.lastName,
        clientPhone: client.phone,
        clientEmail: client.email,
        notes: prepared.notes,
        internalNotes: prepared.internalNotes,
        promoCode: write.promoCode,
        certificateCode: prepared.certificateCode,
        phoneUnverified: admission?.unverified ?? false,
        requestIp: admission?.requestIp ?? null,
        // Who created the visit in the cabinet (A6); an online visit has no creator.
        createdByUserId: actor?.id ?? null,
        createdByStaffId: actor ? prepared.creatorStaffId : null,
        idempotencyKey: request?.idempotencyKey ?? null,
        creationRequestHash: request?.creationRequestHash ?? null,
        createdAt: actionNow(),
        items: {
          create: items.map((item) => ({
            locationId,
            serviceId: item.serviceId,
            staffId: item.staffId,
            sortOrder: item.sortOrder,
            stage: item.stage,
            clientShare: item.clientShare,
            people: item.people,
            startAt: item.startAt,
            endAt: item.endAt,
            serviceTitle: item.serviceTitle,
            serviceDuration: item.serviceDuration,
            basePrice: item.basePrice,
            staffPrice: item.staffPrice,
            listPrice: item.listPrice,
            discountTotal: item.discountTotal,
            chargedPrice: item.chargedPrice,
            customPrice: item.customPrice,
            priceAdjustments: { create: item.priceAdjustments },
            discountChoice: item.discountChoice,
            discountChoiceRuleId: item.discountChoiceRuleId,
            abonementChoice: item.abonementChoice,
            abonementAccountId: item.abonementAccountId,
            abonementCounterId: item.abonementCounterId,
            abonementVisitPrice: item.abonementVisitPrice,
            staffName: item.staffName,
            staffKind: item.staffKind,
          })),
        },
      },
      include: bookingWithItemsInclude,
    });
    // Online, the client booked themselves; from the waitlist, the system did.
    const creator =
      actor ??
      (prepared.waitlist
        ? SYSTEM_ACTOR
        : {
            name: [client.firstName, client.lastName]
              .filter((part) => part.trim())
              .join(' '),
            role: AuditActorRole.CLIENT,
          });
    await this.statusSteps.write(tx, booking.id, booking.status, creator);
    // Where the client came from follows `booking.created` (clients.acquisition subscriber).
    await this.events.created(
      tx,
      booking,
      creator,
      prepared.currency,
      prepared.bundleTitle,
      await this.origin(tx, booking, write),
    );
    const operationActor = actor ?? {
      name: 'System',
      role: AuditActorRole.SYSTEM,
    };
    if (status === BookingStatus.COMPLETED)
      await this.orders.syncForBooking(tx, booking, operationActor);
    if (prepared.products.length > 0) {
      const added = await this.orders.addDraftProductsToBookingOrder(
        booking,
        prepared.products,
        operationActor,
        tx,
        prepared.canOverridePrice,
      );
      await this.orders.publishDraftProductsAdded(tx, added, operationActor);
    }
    if (!prepared.paymentPlan) return booking;
    const payment = await this.bookingPayment.applyLocked(
      tx,
      booking,
      prepared.paymentPlan,
      operationActor,
    );
    return payment.booking;
  }

  /** What made the booking besides a person: the series or the waitlist. */
  private async origin(
    tx: Prisma.TransactionClient,
    booking: BookingWithItems,
    write: NewBookingWrite,
  ): Promise<BookingCreatedOrigin> {
    const { prepared } = write;
    if (prepared.seriesMemberId)
      return {
        origin: BookingEventOrigin.SERIES_MEMBER,
        abonementRanOut: await this.abonementRanOut(tx, booking, write),
      };
    if (prepared.waitlist && !prepared.actor)
      return { origin: BookingEventOrigin.WAITLIST, abonementRanOut: false };
    return {};
  }

  /**
   * The system books a permanent member at the usual price while the session before was by an
   * abonement: staff are told once (docs/companies-groups-tech.md, 6.3). A person who enrolls the
   * client sees it at once. The sessions are read through `tx`: the transaction holds their locks.
   */
  private async abonementRanOut(
    tx: Prisma.TransactionClient,
    booking: BookingWithItems,
    { prepared, session }: NewBookingWrite,
  ): Promise<boolean> {
    if (
      prepared.actor?.role !== AuditActorRole.SYSTEM ||
      !session?.seriesId ||
      booking.items.some((item) => item.abonementAccountId !== null)
    )
      return false;
    const earlier = await this.series.sessionIds(
      session.seriesId,
      { lt: booking.startAt },
      tx,
    );
    if (earlier.length === 0) return false;
    const previous = await tx.booking.findFirst({
      where: {
        clientId: booking.clientId,
        deletedAt: null,
        status: { not: BookingStatus.CANCELLED },
        startAt: { lt: booking.startAt },
        groupSessionId: { in: earlier },
      },
      select: { items: { select: { abonementAccountId: true } } },
      orderBy: { startAt: 'desc' },
    });
    return !!previous?.items.some((item) => item.abonementAccountId !== null);
  }
}
