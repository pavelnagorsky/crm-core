import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { OrderItemStatus } from '../../../orders/enums/order-item-status.enum.js';
import { OrderItemType } from '../../../orders/enums/order-item-type.enum.js';
import { OrderWithItems } from '../../../orders/interfaces/order-with-items.interface.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PaymentInputDto } from '../../../payments/dto/payment-input.dto.js';
import { PaymentsFacade } from '../../../payments/payments.facade.js';
import { BookingCommands } from '../../booking-commands.js';
import { PublicCreateBookingDto } from '../../dto/public-create-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { CancelledBy } from '../../enums/cancelled-by.enum.js';
import { HistoryStepStatus } from '../../enums/history-step-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { HistoryBookedVisit } from '../../interfaces/history-booked-visit.interface.js';
import { HistoryCancelledVisit } from '../../interfaces/history-cancelled-visit.interface.js';
import { HistoryFinishedVisit } from '../../interfaces/history-finished-visit.interface.js';
import { HistoryStepOutcome } from '../../interfaces/history-step-outcome.interface.js';
import { VisitPaymentPlan } from '../../interfaces/visit-payment-plan.interface.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import { visitServicesDue } from '../../rules/visit-payment-due.rules.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { BookingPaymentService } from './booking-payment.service.js';
import { BookingStore } from './booking-store.service.js';

/** The version of a visit nobody has touched since it was booked, and after the CRM has completed it itself. */
const BOOKED_VERSION = 1;
const AUTO_COMPLETED_VERSION = 2;

const PAYMENT_KEY_PREFIX = 'history:';

/**
 * Steps of a visit written by a history import (crm-frontend docs/demo-seeding-plan.md, 4.1): booked, then finished or
 * cancelled, each at its own moment on the action clock. The steps are the usual operations of the module. A repeated
 * step is told by the state of the visit, never by the content of the request; a visit changed by a person is left alone.
 */
@Injectable()
export class BookingHistoryImportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly commands: BookingCommands,
    private readonly store: BookingStore,
    private readonly lifecycle: BookingLifecycleService,
    private readonly bookingPayment: BookingPaymentService,
    private readonly write: BookingWriteLockService,
    private readonly orders: OrdersFacade,
    private readonly payments: PaymentsFacade,
  ) {}

  async book(
    locationId: string,
    visit: HistoryBookedVisit,
    actor: AuditActor,
  ): Promise<HistoryStepOutcome> {
    const made = await this.store.findByKey(locationId, visit.key);
    if (made)
      return outcome(
        made.deletedAt ? HistoryStepStatus.DELETED : HistoryStepStatus.EXISTS,
        made,
      );
    const booking = visit.online
      ? await this.commands.createPublic(
          locationId,
          Object.assign(new PublicCreateBookingDto(), visit.booking, {
            idempotencyKey: visit.key,
          }),
          visit.online.attribution,
          visit.online.traffic,
          {
            ip: 'history-import',
            trusted: {
              phone: visit.booking.phone,
              clientId: null,
              admitVisit: () => Promise.resolve(),
              acceptsAnyTotal: true,
            },
          },
        )
      : await this.commands.createManual(
          locationId,
          { ...visit.booking, idempotencyKey: visit.key, notifyClient: false },
          actor,
        );
    return outcome(HistoryStepStatus.DONE, booking);
  }

  async finish(
    locationId: string,
    visit: HistoryFinishedVisit,
    actor: AuditActor,
  ): Promise<HistoryStepOutcome> {
    const booking = await this.store.findByKey(locationId, visit.key);
    if (!booking || booking.deletedAt) return missing(booking);
    if (visit.status === BookingStatus.NO_SHOW) {
      if (booking.status === BookingStatus.NO_SHOW)
        return outcome(HistoryStepStatus.EXISTS, booking);
      if (!(await this.isUntouched(booking)))
        return outcome(HistoryStepStatus.CHANGED, booking);
      await this.lifecycle.updateStatus(booking, actor, {
        status: BookingStatus.NO_SHOW,
      });
      return outcome(HistoryStepStatus.DONE, booking);
    }
    if (!(await this.isUntouched(booking)))
      return outcome(
        booking.status === BookingStatus.COMPLETED
          ? HistoryStepStatus.EXISTS
          : HistoryStepStatus.CHANGED,
        booking,
      );
    return outcome(
      (await this.complete(booking, visit, actor))
        ? HistoryStepStatus.DONE
        : HistoryStepStatus.EXISTS,
      booking,
    );
  }

  async cancel(
    locationId: string,
    visit: HistoryCancelledVisit,
    actor: AuditActor,
  ): Promise<HistoryStepOutcome> {
    const booking = await this.store.findByKey(locationId, visit.key);
    if (!booking || booking.deletedAt) return missing(booking);
    if (booking.status === BookingStatus.CANCELLED)
      return outcome(HistoryStepStatus.EXISTS, booking);
    if (!(await this.isUntouched(booking)))
      return outcome(HistoryStepStatus.CHANGED, booking);
    const dto = { reason: visit.reason ?? undefined };
    if (visit.online) await this.lifecycle.cancelByClient(booking, dto);
    else
      await this.lifecycle.cancel(booking, actor, CancelledBy.STAFF, {
        ...dto,
        initiator: visit.initiator,
      });
    return outcome(HistoryStepStatus.DONE, booking);
  }

  /**
   * The visit took place: completed, its products sold and paid in one transaction, so a broken run never leaves half
   * of it. False when an earlier run did it all. A visit the CRM completed itself still gets its products and payment.
   */
  private async complete(
    booking: BookingWithItems,
    visit: HistoryFinishedVisit,
    actor: AuditActor,
  ): Promise<boolean> {
    if (!canHaveStatus(BookingStatus.COMPLETED, booking.startAt, actionNow()))
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
    const plan = await this.paymentPlan(booking, visit);
    return withTransactionRetry('booking.history-finish', () =>
      this.db.$transaction(
        async (tx) => {
          if (plan)
            await this.bookingPayment.lockForBooking(tx, booking, plan);
          await this.write.lockUnchangedBooking(tx, booking);
          const completedNow = booking.status !== BookingStatus.COMPLETED;
          // Its order is there since the CRM completed the visit; a payment or goods on it mean the step was done.
          if (!completedNow && (!plan || (await this.isSettled(booking, tx))))
            return false;
          const completed = completedNow
            ? await this.lifecycle.completeInTransaction(booking, actor, tx)
            : booking;
          if (plan) await this.sellAndPay(tx, completed, visit, plan, actor);
          // Filled visits are old news: no review request goes out for them.
          await tx.booking.update({
            where: { id: booking.id },
            data: { reviewRequestSentAt: actionNow() },
          });
          return true;
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
  }

  /** Null when nothing is sold and nothing is due: an abonement covers the visit. */
  private async paymentPlan(
    booking: BookingWithItems,
    visit: HistoryFinishedVisit,
  ): Promise<VisitPaymentPlan | null> {
    const sells = visit.products.length > 0;
    const pays = sells || visitServicesDue(booking).gt(0);
    if (!sells && !(visit.payment && pays)) return null;
    return this.bookingPayment.plan(
      booking.locationId,
      {
        payment: visit.payment
          ? Object.assign(new PaymentInputDto(), visit.payment, {
              idempotencyKey: PAYMENT_KEY_PREFIX + visit.key,
            })
          : undefined,
        confirmAllDraftProducts: sells,
        expectedProductTotal: sells ? '0' : undefined,
      },
      false,
    );
  }

  private async sellAndPay(
    tx: Prisma.TransactionClient,
    booking: BookingWithItems,
    visit: HistoryFinishedVisit,
    plan: VisitPaymentPlan,
    actor: AuditActor,
  ): Promise<void> {
    let expectedProductTotal = plan.expectedProductTotal;
    if (visit.products.length) {
      const added = await this.orders.addDraftProductsToBookingOrder(
        booking,
        visit.products,
        actor,
        tx,
      );
      await this.orders.publishDraftProductsAdded(tx, added, actor);
      // Whatever they cost at that moment: the import sells at the price of the salon.
      expectedProductTotal = draftProductsTotal(added.order);
    }
    await this.bookingPayment.applyLocked(
      tx,
      booking,
      { ...plan, expectedProductTotal },
      actor,
    );
  }

  /** The order of the visit has a payment or goods: more than the CRM adds when it completes a visit itself. */
  private async isSettled(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const order = await this.orders.findBookingOrder(booking, tx);
    if (!order) return false;
    return (
      order.items.some((item) => item.type === OrderItemType.PRODUCT) ||
      (await this.payments.paidAmount(tx, order.id)).gt(0)
    );
  }

  /** As it was booked, or completed since by the CRM itself: nobody has changed it. */
  private async isUntouched(booking: BookingWithItems): Promise<boolean> {
    if (
      booking.status === BookingStatus.CONFIRMED ||
      booking.status === BookingStatus.PENDING
    )
      return booking.version === BOOKED_VERSION;
    if (
      booking.status !== BookingStatus.COMPLETED ||
      booking.version !== AUTO_COMPLETED_VERSION
    )
      return false;
    const last = await this.db.bookingStatusStep.findFirst({
      where: { bookingId: booking.id },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      select: { automatic: true },
    });
    return last?.automatic === true;
  }
}

function outcome(
  status: HistoryStepStatus,
  booking: BookingWithItems,
): HistoryStepOutcome {
  return { status, bookingId: booking.id };
}

function missing(deleted: BookingWithItems | null): HistoryStepOutcome {
  return deleted
    ? outcome(HistoryStepStatus.DELETED, deleted)
    : { status: HistoryStepStatus.NOT_FOUND, bookingId: null };
}

function draftProductsTotal(order: OrderWithItems): Prisma.Decimal {
  return order.items
    .filter(
      (item) =>
        item.type === OrderItemType.PRODUCT &&
        item.status === OrderItemStatus.DRAFT,
    )
    .reduce((sum, item) => sum.plus(item.lineTotal), MoneyUtils.decimal(0));
}
