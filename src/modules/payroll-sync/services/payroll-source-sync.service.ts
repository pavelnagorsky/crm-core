import { Injectable } from '@nestjs/common';
import { BookingStatus, EarningChangeReason, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { OrderSoldLines } from '../../orders/interfaces/order-sold-lines.interface.js';
import { CommissionSyncDifference } from '../../payroll/earnings/interfaces/commission-sync-difference.interface.js';
import { CommissionSyncTrigger } from '../../payroll/earnings/interfaces/commission-sync-trigger.interface.js';
import { PayrollFacade } from '../../payroll/payroll.facade.js';
import { PayrollNoteData } from '../interfaces/payroll-note-data.interface.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { PaymentEventData } from '../../payments/interfaces/payment-event-data.interface.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { bonusShareLines } from '../rules/bonus-share-lines.rules.js';
import { groupSessionLines } from '../rules/group-session-lines.rules.js';
import { orderCommissionLines } from '../rules/order-commission-lines.rules.js';
import { visitCommissionLines } from '../rules/visit-commission-lines.rules.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';

/**
 * Brings the commissions of a visit, an order or a group session to their state now (docs/refactoring-plan.md, D1):
 * reads the source in its own transaction under the source lock and hands its lines to payroll.
 * A visit order is synced with its visit. Any event of a source may come late, twice or out of
 * order: the sync writes only what is missing.
 */
@Injectable()
export class PayrollSourceSyncService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsFacade,
    private readonly orders: OrdersFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly payroll: PayrollFacade,
    private readonly payments: PaymentsFacade,
    private readonly groupSessions: GroupSessionsFacade,
  ) {}

  syncBooking(
    bookingId: string,
    event: DomainEventMessage<PayrollNoteData>,
    changeReason?: EarningChangeReason,
  ): Promise<void> {
    return this.inSourceLock(bookingId, async () => {
      await this.syncBookingIn(bookingId, triggerOf(event, changeReason));
    });
  }

  /** The rates of the trainer for a group session: who leads it and how many came, as of now. */
  syncGroupSession(
    sessionId: string,
    event: DomainEventMessage<PayrollNoteData>,
  ): Promise<void> {
    return this.inSourceLock(sessionId, async () => {
      await this.syncGroupSessionIn(sessionId, triggerOf(event));
    });
  }

  /** An order of a visit syncs with the visit, so both read the same state. */
  async syncOrder(
    orderId: string,
    event: DomainEventMessage<PayrollNoteData>,
    changeReason?: EarningChangeReason,
  ): Promise<void> {
    const order = await this.db.$transaction(() =>
      this.orders.soldLines({ orderId }),
    );
    if (!order) return;
    if (order.bookingId)
      return this.syncBooking(order.bookingId, event, changeReason);
    return this.inSourceLock(orderId, async () => {
      const current = await this.orders.soldLines({ orderId });
      if (current)
        await this.syncOrderIn(current, triggerOf(event, changeReason));
    });
  }

  /**
   * A payment of the order changed: the bonus share of its lines may have moved
   * (docs/loyalty-stage2-api.md, section 13). Corrections say BONUS_PART_CHANGED when the operation
   * (or the one it replaces) has a BONUS record; otherwise they keep the usual reason.
   */
  async syncPayment(
    orderId: string,
    event: DomainEventMessage<PayrollNoteData & PaymentEventData>,
  ): Promise<void> {
    const bonus = await this.db.$transaction(() => this.touchesBonus(event));
    return this.syncOrder(
      orderId,
      event,
      bonus ? EarningChangeReason.BONUS_PART_CHANGED : undefined,
    );
  }

  private async touchesBonus(
    event: DomainEventMessage<PaymentEventData>,
  ): Promise<boolean> {
    const { locationId } = event;
    const { orderId, operationId } = event.data;
    if (!locationId) return false;
    const operation = await this.payments.findOperation(
      locationId,
      orderId,
      operationId,
    );
    const replaced = operation?.replacesOperationId
      ? await this.payments.findOperation(
          locationId,
          orderId,
          operation.replacesOperationId,
        )
      : null;
    return [operation, replaced].some((candidate) =>
      candidate?.payments.some(
        (record) => record.method === PaymentMethod.BONUS,
      ),
    );
  }

  /** A certificate or abonement changed after the sale: sync the order that sold it. */
  async syncLoyaltyAccount(
    accountId: string,
    event: DomainEventMessage<PayrollNoteData>,
  ): Promise<void> {
    const account = await this.loyalty.findAccount(accountId);
    if (account) await this.syncOrder(account.orderId, event);
  }

  /** Dry run for the convergence check: what a sync of the visit would write now. */
  differencesOfBooking(bookingId: string): Promise<CommissionSyncDifference[]> {
    return this.syncBookingIn(bookingId, null);
  }

  /** Dry run for the convergence check: what a sync of a sale would write now. */
  async differencesOfOrder(
    orderId: string,
  ): Promise<CommissionSyncDifference[]> {
    const order = await this.orders.soldLines({ orderId });
    return order ? this.syncOrderIn(order, null) : [];
  }

  /**
   * Dry run for a preview: what a sync would write if the visit were `draft` (the visit as an
   * action would leave it, not saved), with its order as it is now and its group session as it
   * would be with the draft.
   */
  async differencesOfDraft(
    draft: BookingWithItems,
  ): Promise<CommissionSyncDifference[]> {
    const visit = await this.syncVisit(draft, null);
    if (!draft.groupSessionId) return visit;
    return [
      ...visit,
      ...(await this.syncGroupSessionIn(draft.groupSessionId, null, draft)),
    ];
  }

  /** `draft`: a participant as an action would leave it, counted instead of its stored state. */
  private async syncGroupSessionIn(
    sessionId: string,
    trigger: CommissionSyncTrigger | null,
    draft?: BookingWithItems,
  ): Promise<CommissionSyncDifference[]> {
    const session = await this.groupSessions.findForPayroll(sessionId);
    if (!session) return [];
    const locale = await this.localeOf(session.locationId);
    if (!locale) return [];
    const attendance = (
      await this.bookings.sessionAttendance(sessionId)
    ).filter((booking) => booking.bookingId !== draft?.id);
    if (draft?.status === BookingStatus.COMPLETED && !draft.deletedAt)
      attendance.push({ bookingId: draft.id, people: draft.partySize });
    const source = {
      locationId: session.locationId,
      currency: locale.currency,
      timezone: locale.timezone,
      scope: { groupSessionId: sessionId },
      lines: groupSessionLines(
        session,
        attendance.reduce((sum, booking) => sum + booking.people, 0),
        locale.timezone,
      ),
    };
    return trigger
      ? this.payroll.syncSource(source, trigger)
      : this.payroll.syncDifferences(source);
  }

  private async syncBookingIn(
    bookingId: string,
    trigger: CommissionSyncTrigger | null,
  ): Promise<CommissionSyncDifference[]> {
    const booking = await this.bookings.findIncludingDeleted(bookingId);
    return booking ? this.syncVisit(booking, trigger) : [];
  }

  private async syncVisit(
    booking: BookingWithItems,
    trigger: CommissionSyncTrigger | null,
  ): Promise<CommissionSyncDifference[]> {
    const bookingId = booking.id;
    const locale = await this.localeOf(booking.locationId);
    if (!locale) return [];
    const order = await this.orders.soldLines({ bookingId });
    const bonusParts = await this.bonusParts(booking, order?.orderId ?? null);
    const source = {
      locationId: booking.locationId,
      currency: locale.currency,
      timezone: locale.timezone,
      scope: { bookingId },
      lines: visitCommissionLines(
        booking,
        locale.timezone,
        order?.orderId ?? null,
        bonusParts,
      ),
    };
    const visit = trigger
      ? await this.payroll.syncSource(source, trigger)
      : await this.payroll.syncDifferences(source);
    const sold = order
      ? await this.syncOrderIn(order, trigger, bonusParts)
      : [];
    return [...visit, ...sold];
  }

  private async syncOrderIn(
    order: OrderSoldLines,
    trigger: CommissionSyncTrigger | null,
    visitBonusParts?: ReadonlyMap<string, Prisma.Decimal>,
  ): Promise<CommissionSyncDifference[]> {
    const locale = await this.localeOf(order.locationId);
    if (!locale) return [];
    const refunded = await this.loyalty.refundedByOrderItems(
      order.lines.map((line) => line.orderItemId),
    );
    const bonusParts =
      visitBonusParts ?? (await this.bonusParts(null, order.orderId));
    const source = {
      locationId: order.locationId,
      currency: locale.currency,
      timezone: locale.timezone,
      scope: { orderId: order.orderId },
      lines: orderCommissionLines(order, locale.timezone, refunded, bonusParts),
    };
    return trigger
      ? this.payroll.syncSource(source, trigger)
      : this.payroll.syncDifferences(source);
  }

  /**
   * The share of each line in the bonus part of the order payment (docs/loyalty-stage2-api.md,
   * sections 6 and 13), by booking item or order item id: read from the order and its active
   * BONUS payments with the program scope stored on the payment, so a replaced or refunded
   * payment moves it and a later change of the program does not. Empty without bonuses.
   */
  private async bonusParts(
    booking: BookingWithItems | null,
    orderId: string | null,
  ): Promise<Map<string, Prisma.Decimal>> {
    if (!orderId) return new Map();
    const totals = (await this.payments.totalsByOrders([orderId])).get(orderId);
    if (!totals || totals.bonusAmount.lte(0)) return new Map();
    // The scope the payment was made with, not the program now: master pay does not move.
    const spendScope = totals.payment?.payments.find(
      (record) => record.method === PaymentMethod.BONUS,
    )?.bonusSpendScope;
    if (!spendScope) return new Map();
    const lines = bonusShareLines(
      booking,
      await this.orders.purchaseLines({ orderId }),
    );
    return this.loyalty.bonusLineShares(lines, totals.bonusAmount, {
      spendScope,
    });
  }

  /** null: the location is deleted or blocked; its commissions stay as they are. */
  private async localeOf(
    locationId: string,
  ): Promise<{ timezone: string; currency: string } | null> {
    return (
      (await this.locations.getLocalesByIds([locationId])).get(locationId) ??
      null
    );
  }

  /** One sync of a source at a time: two events of a visit handled together would both write. */
  private inSourceLock<T>(
    sourceId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.db.$transaction(
      async () => {
        await AdvisoryLock.xact('payroll-sync', sourceId);
        return operation();
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
  }
}

function triggerOf(
  event: DomainEventMessage<PayrollNoteData>,
  changeReason?: EarningChangeReason,
): CommissionSyncTrigger {
  return {
    eventId: event.id,
    occurredAt: new Date(event.occurredAt),
    actor: event.actor,
    note: event.data.payrollNote?.trim() || null,
    ...(changeReason && { changeReason }),
  };
}
