import { HttpStatus, Injectable } from '@nestjs/common';
import { partySizeOf } from '../../../calendar/rules/booking-lines.js';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { AddOrderItemsDto } from '../../../orders/dto/add-order-items.dto.js';
import { OrderWithItems } from '../../../orders/interfaces/order-with-items.interface.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { stockOptions } from '../../../orders/rules/stock-options.rules.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { editTrafficSource } from '../../../booking-traffic/rules/traffic-source-edit.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingReadService } from '../read/booking-read.service.js';
import {
  BookingClientLink,
  BookingClientLinkService,
  clientLink,
} from './booking-client-link.service.js';
import { BookingPaymentService } from './booking-payment.service.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { GroupSeatsService } from './group-seats.service.js';
import { VisitGuards } from './visit-guards.service.js';
import { BookingCompositionService } from '../booking-composition.service.js';
import { assertRepricingAllowed } from '../../rules/booking-repricing.rules.js';
import {
  assertParticipantEdit,
  isSessionParticipant,
} from '../../rules/group-participant.rules.js';
import { editsComposition } from '../../rules/booking-composition.rules.js';
import {
  bookingPricePatches,
  editMovesBooking,
} from '../../rules/booking-price-patches.rules.js';

/**
 * Edits of a booking (PUT bookings/:id) and draft products of its order. Status changes,
 * cancellation and deletion are BookingLifecycleService.
 */
@Injectable()
export class BookingMutationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly orders: OrdersFacade,
    private readonly read: BookingReadService,
    private readonly write: BookingWriteLockService,
    private readonly events: BookingEventsService,
    private readonly reschedule: BookingRescheduleService,
    private readonly clientLink: BookingClientLinkService,
    private readonly bookingPayment: BookingPaymentService,
    private readonly repricing: BookingRepricingService,
    private readonly loyalty: LoyaltyFacade,
    private readonly guards: VisitGuards,
    private readonly composition: BookingCompositionService,
    private readonly seats: GroupSeatsService,
  ) {}

  async update(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingDto,
    canReplacePayment = false,
    canAdjustStock = false,
  ): Promise<BookingWithItems> {
    if (dto.isCustomTime === true && old.channel !== BookingChannel.MANUAL)
      throw new AppException(
        ErrorCode.BOOKING_CUSTOM_TIME_MANUAL_ONLY,
        HttpStatus.BAD_REQUEST,
      );
    assertParticipantEdit(old, dto);
    assertRepricingAllowed(old, dto.pricing);

    const trafficWrite = this.trafficWrite(old, dto);
    // Prices of removed services go with them.
    const removed = new Set(dto.removeItemIds ?? []);
    const pricePatches = bookingPricePatches(old, dto).filter(
      (patch) => !removed.has(patch.id),
    );
    const clientDraft = await this.clientLink.resolve(old, dto);
    const certificateWrite = await this.certificateWrite(old, dto);
    // Confirming products and paying come after the edit, in the same transaction.
    const planned = await this.bookingPayment.plan(
      old.locationId,
      {
        payment: dto.payment,
        confirmProductItemIds: dto.confirmProductItemIds,
        expectedProductTotal: dto.expectedProductTotal,
      },
      canReplacePayment,
    );
    const paymentPlan = planned && {
      ...planned,
      stock: stockOptions(dto.adjustMissingStock, canAdjustStock, actor),
    };
    // Services added and removed (R13) are laid out first, then moved with the visit.
    const composition = editsComposition(dto)
      ? await this.composition.plan(
          old,
          dto.addItems ?? [],
          dto.removeItemIds ?? [],
          pricePatches.map((patch) => ({
            itemId: patch.id,
            durationMinutes: patch.durationMinutes,
            people: patch.people,
          })),
        )
      : null;
    const move =
      editMovesBooking(dto) || composition
        ? await this.reschedule.planMove(old, dto, false, composition)
        : null;
    // A discount picked again, a changed promo code, RECALCULATE or changed services: fresh
    // layers at the final staff and time of the items, after a move in the same request.
    const repricing = await this.repricing.plan(
      old,
      dto.items ? { ...dto, items: pricePatches } : dto,
      move?.items ?? old.items,
      clientDraft ? clientDraft.clientId : old.clientId,
      composition,
    );
    const priceWrite = this.repricing.bookingWrite(
      repricing,
      pricePatches,
      composition,
    );
    const data = {
      isCustomTime: dto.isCustomTime ?? undefined,
      notes: dto.notes !== undefined ? (dto.notes ?? null) : undefined,
      ...certificateWrite,
      internalNotes:
        dto.internalNotes !== undefined
          ? (dto.internalNotes ?? null)
          : undefined,
      ...trafficWrite,
      ...priceWrite,
      ...(composition && { partySize: partySizeOf(composition.items) }),
    } satisfies Prisma.BookingUpdateInput;

    // Another client of a participant must not be in the session yet: checked under its lock.
    const seatedIn =
      clientDraft &&
      isSessionParticipant(old) &&
      old.status !== BookingStatus.CANCELLED
        ? old.groupSessionId
        : null;

    // Lock order (CLAUDE.md): payment key, limited promotions and abonements, the group session, the
    // booking, the staff-day slots of a move. A deadlock retry runs it all again: nothing is kept between runs.
    return withTransactionRetry('booking.update', () =>
      this.db.$transaction(
        async (tx) => {
          const replay = paymentPlan
            ? await this.bookingPayment.lockForBooking(tx, old, paymentPlan)
            : null;
          // The promotions the new layers use still have room, counted under their lock.
          await this.repricing.holdLimits(tx, old, repricing);
          if (seatedIn) await this.seats.lock(tx, seatedIn);
          await this.write.lockUnchangedBooking(tx, old);
          const schedule = move
            ? await this.reschedule.applyMove(tx, old, move)
            : {};
          const link = clientDraft?.byPhone
            ? clientLink(
                await this.guards.clientByPhone(
                  tx,
                  clientDraft.byPhone.brandId,
                  clientDraft.byPhone,
                ),
              )
            : clientDraft;
          if (seatedIn)
            await this.seats.assertClientFree(
              tx,
              seatedIn,
              link?.clientId ?? null,
              old.id,
            );
          const updated = await tx.booking.update({
            where: { id: old.id },
            data: {
              ...data,
              ...this.contactWrite(old, dto, link),
              ...schedule,
            },
            include: bookingWithItemsInclude,
          });
          await this.events.edited(
            tx,
            old,
            updated,
            actor,
            dto.payrollNote?.trim() || null,
          );
          if (
            old.status === BookingStatus.COMPLETED &&
            (move || composition || pricePatches.length > 0 || repricing)
          )
            await this.orders.syncForBooking(tx, updated, actor);
          // A booking order follows the client the booking is moved to; so does the client's
          // first booking, and a corrected source of that booking.
          if (link) await this.orders.syncBookingClient(updated, tx);
          // Draft products follow the context of the visit: start, client, promo code, services.
          await this.orders.repriceBookingDrafts(updated, tx);
          // A retry of the same payment has done its step already. The payment may complete,
          // sell and pay the visit.
          if (!paymentPlan || replay) return updated;
          const outcome = await this.bookingPayment.applyLocked(
            tx,
            updated,
            paymentPlan,
            actor,
          );
          return outcome.booking;
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
  }

  async addProducts(
    locationId: string,
    bookingId: string,
    actor: AuditActor,
    dto: AddOrderItemsDto & { expectedVersion: number },
    canOverridePrice = false,
  ): Promise<OrderWithItems> {
    const booking = await this.read.findByIdInLocation(locationId, bookingId);
    const added = await withTransactionRetry('booking.add-products', () =>
      this.db.$transaction(async (tx) => {
        await this.write.lockUnchangedBooking(tx, booking, dto.expectedVersion);
        const result = await this.orders.addDraftProductsToBookingOrder(
          booking,
          dto.items,
          actor,
          tx,
          canOverridePrice,
        );
        await this.orders.publishDraftProductsAdded(tx, result, actor);
        return result;
      }),
    );
    return added.order;
  }

  /** Staff pick the source of a manual booking only; an online one keeps what was recorded. */
  private trafficWrite(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Pick<
    Prisma.BookingUpdateInput,
    'trafficSource' | 'trafficSourceDetail'
  > | null {
    if (
      dto.trafficSource === undefined &&
      dto.trafficSourceDetail === undefined
    )
      return null;
    if (old.channel !== BookingChannel.MANUAL)
      throw new AppException(
        ErrorCode.BOOKING_TRAFFIC_SOURCE_READ_ONLY,
        HttpStatus.BAD_REQUEST,
      );
    const { source, detail } = editTrafficSource(
      {
        source: old.trafficSource as TrafficSource | null,
        detail: old.trafficSourceDetail,
      },
      dto.trafficSource,
      dto.trafficSourceDetail,
    );
    return { trafficSource: source, trafficSourceDetail: detail };
  }

  /**
   * The certificate code the client named: omitted keeps it, null or an empty string clears it
   * without a check, a different code must be an ACTIVE certificate valid at the location.
   */
  private async certificateWrite(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<Pick<Prisma.BookingUpdateInput, 'certificateCode'>> {
    if (dto.certificateCode === undefined) return {};
    if (!dto.certificateCode?.trim()) return { certificateCode: null };
    const normalized = this.loyalty.normalizeCode(dto.certificateCode);
    if (normalized !== null && normalized === old.certificateCode) return {};
    return {
      certificateCode: await this.loyalty.assertCodeForBooking(
        old.locationId,
        dto.certificateCode,
      ),
    };
  }

  /** The client the edit links, or contact fields that edit the snapshot only. */
  private contactWrite(
    old: BookingWithItems,
    dto: UpdateBookingDto,
    link: BookingClientLink | null,
  ): Pick<
    Prisma.BookingUpdateInput,
    | 'client'
    | 'clientFirstName'
    | 'clientLastName'
    | 'clientPhone'
    | 'clientEmail'
  > {
    if (!link)
      return {
        clientFirstName: dto.firstName ?? old.clientFirstName,
        clientLastName: dto.lastName ?? old.clientLastName,
        clientPhone: dto.phone ?? old.clientPhone,
        clientEmail:
          dto.email !== undefined ? (dto.email ?? null) : old.clientEmail,
      };
    return {
      client: link.clientId
        ? { connect: { id: link.clientId } }
        : { disconnect: true },
      clientFirstName: link.clientFirstName,
      clientLastName: link.clientLastName,
      clientPhone: link.clientPhone,
      clientEmail: link.clientEmail,
    };
  }
}
