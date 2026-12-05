import { HttpStatus, Injectable } from '@nestjs/common';
import { Booking, CancelledBy, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { AddOrderItemsDto } from '../../../orders/dto/add-order-items.dto.js';
import { OrderProductItemDto } from '../../../orders/dto/order-product-item.dto.js';
import { OrderWithItems } from '../../../orders/interfaces/order-with-items.interface.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { StaffEarningsService } from '../../../payroll/earnings/services/staff-earnings.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { CancelBookingDto } from '../../dto/cancel-booking.dto.js';
import { UpdateBookingItemPriceDto } from '../../dto/update-booking-item-price.dto.js';
import { UpdateBookingStatusDto } from '../../dto/update-booking-status.dto.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { TrafficSource } from '../../../../shared/traffic/enums/traffic-source.enum.js';
import { editTrafficSource } from '../../../../shared/traffic/rules/traffic-source-edit.rules.js';
import { BookingWriteHooks } from '../../interfaces/booking-write-hooks.interface.js';
import { VisitPaymentOutcome } from '../../interfaces/visit-payment-outcome.interface.js';
import { PaymentOperationWithPayments } from '../../../payments/interfaces/payment-operation-with-payments.interface.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingReadService } from '../read/booking-read.service.js';
import {
  BookingClientLink,
  BookingClientLinkService,
} from './booking-client-link.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { BookingPaymentService } from './booking-payment.service.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { assertRepricingAllowed } from '../../rules/booking-repricing.rules.js';
import { BookingRepricing } from '../../interfaces/booking-repricing.interface.js';

@Injectable()
export class BookingMutationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staffEarnings: StaffEarningsService,
    private readonly orders: OrdersFacade,
    private readonly read: BookingReadService,
    private readonly write: BookingWriteLockService,
    private readonly events: BookingEventsService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly reschedule: BookingRescheduleService,
    private readonly clientLink: BookingClientLinkService,
    private readonly bookingPayment: BookingPaymentService,
    private readonly repricing: BookingRepricingService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  async update(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingDto,
    canReplacePayment = false,
  ): Promise<BookingWithItems> {
    const bookingId = old.id;
    if (dto.isCustomTime === true && old.channel !== BookingChannel.MANUAL)
      throw new AppException(
        ErrorCode.BOOKING_CUSTOM_TIME_MANUAL_ONLY,
        HttpStatus.BAD_REQUEST,
      );
    assertRepricingAllowed(old, dto.pricing);

    const manualIntervalChanging = dto.endAt !== undefined;
    const slotChanging =
      dto.startAt !== undefined ||
      dto.staffId !== undefined ||
      Boolean(dto.staffAssignments?.length);
    const trafficWrite = this.trafficWrite(old, dto);
    const pricePatches = this.pricePatches(old, dto);
    const clientLink = await this.clientLink.resolve(old, dto);
    const certificateWrite = await this.certificateWrite(old, dto);
    // Confirming products and paying come after the edit, in the same transaction.
    const paymentPlan = await this.bookingPayment.plan(
      old.locationId,
      {
        payment: dto.payment,
        confirmProductItemIds: dto.confirmProductItemIds,
        expectedProductTotal: dto.expectedProductTotal,
      },
      canReplacePayment,
    );
    const updateArgs = {
      where: { id: bookingId },
      data: {
        isCustomTime: dto.isCustomTime ?? undefined,
        ...(clientLink
          ? this.clientLinkWrite(clientLink)
          : {
              clientFirstName: dto.firstName ?? old.clientFirstName,
              clientLastName: dto.lastName ?? old.clientLastName,
              clientPhone: dto.phone ?? old.clientPhone,
              clientEmail:
                dto.email !== undefined ? (dto.email ?? null) : old.clientEmail,
            }),
        notes: dto.notes !== undefined ? (dto.notes ?? null) : undefined,
        ...certificateWrite,
        internalNotes:
          dto.internalNotes !== undefined
            ? (dto.internalNotes ?? null)
            : undefined,
        ...trafficWrite,
      },
      include: bookingWithItemsInclude,
    } satisfies Prisma.BookingUpdateArgs;
    // A booking order follows the client the booking is moved to; so does the client's first
    // booking, and a corrected source of that booking.
    const payment: {
      replay: PaymentOperationWithPayments | null;
      outcome: VisitPaymentOutcome | null;
    } = { replay: null, outcome: null };
    // A discount picked again, a changed promo code or RECALCULATE: fresh layers at the final
    // staff and time of the items, after a move in the same request.
    const priced: { repricing: BookingRepricing | null } = { repricing: null };
    const prepare = async (items: BookingWithItems['items']) => {
      priced.repricing = await this.repricing.plan(
        old,
        dto.items ? { ...dto, items: pricePatches } : dto,
        items,
        clientLink ? clientLink.clientId : old.clientId,
      );
      return this.repricing.bookingWrite(priced.repricing, pricePatches);
    };
    const hooks: BookingWriteHooks = {
      prepare,
      beforeLock: async (tx) => {
        if (paymentPlan)
          payment.replay = await this.bookingPayment.lockForBooking(
            tx,
            old,
            paymentPlan,
          );
        // The promotions the new layers use still have room, counted under their lock.
        await this.repricing.holdLimits(tx, old, priced.repricing);
      },
      afterUpdate: async (booking, tx) => {
        if (clientLink) await this.orders.syncBookingClient(booking, tx);
        // Draft products follow the context of the visit: start, client, promo code, services.
        await this.orders.repriceBookingDrafts(booking, tx);
        if (clientLink || trafficWrite)
          await this.clientLink.syncAcquisition(old, booking, tx);
        // A retry of the same payment has done its step already.
        if (paymentPlan && !payment.replay)
          payment.outcome = await this.bookingPayment.applyLocked(
            tx,
            booking,
            paymentPlan,
            actor,
          );
      },
    };
    let updated: BookingWithItems;
    if (manualIntervalChanging || slotChanging) {
      updated = await this.reschedule.reschedule(
        old,
        dto,
        updateArgs.data,
        actor,
        hooks,
      );
    } else {
      const priceWrite = await prepare(old.items);
      updated = await this.db.$transaction(
        async (tx) => {
          await hooks.beforeLock?.(tx);
          await this.write.lockUnchangedBooking(tx, old);
          const result = await tx.booking.update({
            ...updateArgs,
            data: { ...updateArgs.data, ...priceWrite },
          });
          if (
            old.status === BookingStatus.COMPLETED &&
            (pricePatches.length > 0 || priced.repricing)
          ) {
            const order = await this.orders.syncCompletedBooking(
              result,
              actor,
              tx,
            );
            await this.staffEarnings.syncForCompletedBooking(
              result,
              actor,
              tx,
              order,
            );
          }
          await this.events.edited(tx, old, result, actor);
          await hooks.afterUpdate?.(result, tx);
          return result;
          // The hooks may complete, sell and pay the visit in the same transaction.
        },
        { maxWait: 5_000, timeout: 30_000 },
      );
    }

    return payment.outcome?.booking ?? updated;
  }

  async addProduct(
    locationId: string,
    bookingId: string,
    actor: AuditActor,
    dto: OrderProductItemDto,
    canOverridePrice = false,
  ): Promise<OrderWithItems> {
    return this.addProducts(
      locationId,
      bookingId,
      actor,
      { items: [dto] },
      canOverridePrice,
    );
  }

  async addProducts(
    locationId: string,
    bookingId: string,
    actor: AuditActor,
    dto: AddOrderItemsDto,
    canOverridePrice = false,
  ): Promise<OrderWithItems> {
    const booking = await this.read.findByIdInLocation(locationId, bookingId);
    const added = await this.db.$transaction(async (tx) => {
      const result = await this.orders.addDraftProductsToBookingOrder(
        booking,
        dto.items,
        actor,
        tx,
        canOverridePrice,
      );
      await this.orders.publishDraftProductsAdded(tx, result, actor);
      return result;
    });
    return added.order;
  }

  updateStatus(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingWithItems> {
    return this.lifecycle.updateStatus(old, actor, dto);
  }

  completeElapsed(now = new Date()): Promise<number> {
    return this.lifecycle.completeElapsed(now);
  }

  cancel(
    booking: BookingWithItems,
    actor: AuditActor,
    cancelledBy: CancelledBy,
    dto: CancelBookingDto,
  ): Promise<Booking> {
    return this.lifecycle.cancel(booking, actor, cancelledBy, dto);
  }

  delete(booking: BookingWithItems, actor: AuditActor): Promise<void> {
    return this.lifecycle.delete(booking, actor);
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

  private pricePatches(
    old: BookingWithItems,
    dto: UpdateBookingDto,
  ): UpdateBookingItemPriceDto[] {
    const patches = dto.items ?? [];
    if (patches.length === 0) return [];
    const known = new Map(old.items.map((item) => [item.id, item]));
    return patches.map((patch) => {
      const item = known.get(patch.id);
      if (!item) {
        throw new AppException(
          ErrorCode.BOOKING_ITEM_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      }
      // The dialog sends every price back: the price of an item without a custom one, unchanged,
      // is not a custom price (an abonement visit at 0.00 stays by the abonement).
      return item.customPrice === null &&
        patch.customPrice != null &&
        new Prisma.Decimal(patch.customPrice).equals(item.chargedPrice)
        ? { ...patch, customPrice: null }
        : patch;
    });
  }

  private clientLinkWrite(
    link: BookingClientLink,
  ): Pick<
    Prisma.BookingUpdateInput,
    | 'client'
    | 'clientFirstName'
    | 'clientLastName'
    | 'clientPhone'
    | 'clientEmail'
  > {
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
