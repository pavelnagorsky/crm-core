import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Booking, CancelledBy, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  ACTIVE_LOCATION_WHERE,
  automaticProcessingLocationWhere,
} from '../../../../shared/database/active-business.where.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PaymentsFacade } from '../../../payments/payments.facade.js';
import { StaffEarningsService } from '../../../payroll/earnings/services/staff-earnings.service.js';
import { StaffBookingAction } from '../../../staff-notifications/enums/staff-booking-action.enum.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { CancelBookingDto } from '../../dto/cancel-booking.dto.js';
import { UpdateBookingStatusDto } from '../../dto/update-booking-status.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import {
  clientNoticeSendAt,
  NO_CLIENT_NOTICE,
  restoredClientNotice,
  staffCancelClientNotice,
} from '../../rules/booking-client-notice.rules.js';
import { toSmsBooking } from '../../utils/sms-booking.js';
import {
  ACTIVE_BOOKING_STATUSES,
  AUTO_COMPLETABLE_STATUSES,
} from '../../rules/booking-cron.rules.js';
import {
  assertClientCanConfirmBooking,
  assertClientCanManageBooking,
} from '../../rules/booking-client.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';

@Injectable()
export class BookingLifecycleService {
  private readonly logger = new Logger(BookingLifecycleService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly calendar: CalendarFacade,
    private readonly locationService: LocationService,
    private readonly staffEarnings: StaffEarningsService,
    private readonly orders: OrdersFacade,
    private readonly write: BookingWriteLockService,
    private readonly events: BookingEventsService,
    private readonly reschedule: BookingRescheduleService,
    private readonly notifications: NotificationsService,
    private readonly payments: PaymentsFacade,
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  updateStatus(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingWithItems> {
    return this.changeStatus(old, actor, dto, false);
  }

  /** PENDING -> CONFIRMED by the client before the visit; no "confirmed" SMS or email to the client. */
  async confirmByClient(booking: BookingWithItems): Promise<BookingWithItems> {
    assertClientCanConfirmBooking(booking);
    const actor: AuditActor = {
      name: `${booking.clientFirstName} ${booking.clientLastName}`.trim(),
      role: AuditActorRole.CLIENT,
    };
    return this.changeStatus(
      booking,
      actor,
      { status: BookingStatus.CONFIRMED },
      true,
    );
  }

  private async changeStatus(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingStatusDto,
    byClient: boolean,
  ): Promise<BookingWithItems> {
    const { locationId, id: bookingId } = old;
    const reversesCommission =
      old.status === BookingStatus.COMPLETED &&
      dto.status !== BookingStatus.COMPLETED;
    const reversalReason = reversesCommission
      ? this.optionalReason(dto.reason)
      : null;
    const updated = await this.db.$transaction(async (tx) => {
      const notice = await this.write.lockUnchangedBooking(tx, old);
      // The visit may have started while waiting for the lock.
      if (byClient) assertClientCanConfirmBooking(old);
      if (ACTIVE_BOOKING_STATUSES.includes(dto.status)) {
        await this.write.lockActiveLocation(locationId, tx);
        if (old.status === BookingStatus.CANCELLED) {
          await this.reschedule.restoreBookingEvents(old, tx);
        }
      }
      const result = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: dto.status,
          ...(ACTIVE_BOOKING_STATUSES.includes(dto.status)
            ? old.status === BookingStatus.CANCELLED &&
              restoredClientNotice(notice, old.startAt)
            : NO_CLIENT_NOTICE),
          ...(old.status === BookingStatus.CANCELLED
            ? { cancelledAt: null, cancelledBy: null, cancellationReason: null }
            : {}),
        },
        include: bookingWithItemsInclude,
      });
      // The client who confirmed needs no SMS about it.
      if (
        !byClient &&
        old.status === BookingStatus.PENDING &&
        dto.status === BookingStatus.CONFIRMED
      )
        await this.clientNotifications.queueSelfEvent(
          tx,
          toSmsBooking(result),
          'REQUEST_CONFIRMED',
        );
      // A pending "awaiting confirmation" or reminder email would contradict the new status.
      if (dto.status !== old.status)
        await this.notifications.cancelPendingForBooking(bookingId, tx);
      if (
        dto.status === BookingStatus.COMPLETED &&
        old.status !== BookingStatus.COMPLETED
      ) {
        await this.syncCompletion(result, actor, tx);
      } else if (reversesCommission) {
        await this.orders.reverseCompletedBookingServices(result, tx);
        await this.staffEarnings.reverseForBooking(
          result,
          reversalReason,
          actor,
          tx,
        );
      }
      return result;
    });
    this.logger.log(
      `booking status: id=${bookingId} locationId=${old.locationId} from=${old.status} to=${dto.status}`,
    );
    this.events.audit({
      locationId: old.locationId,
      entityId: bookingId,
      eventType: AuditEvent.BOOKING_STATUS_CHANGED,
      actionType: AuditActionType.MODIFY,
      actor,
      payload: {
        from: old.status,
        to: dto.status,
        ...(reversalReason ? { reason: reversalReason } : {}),
      },
    });
    if (byClient)
      this.events.notifyStaffOfClient(bookingId, StaffBookingAction.CONFIRMED);
    // Only a restored booking matters to its masters; other statuses do not notify them.
    else if (old.status === BookingStatus.CANCELLED)
      this.events.notifyStaffOfChange(bookingId, old, actor);
    if (!byClient && dto.status === BookingStatus.CONFIRMED)
      await this.events.notifyStatus(old, 'CONFIRMED');
    return updated;
  }

  /**
   * Completes a PENDING or CONFIRMED visit inside the caller's transaction, as PATCH status
   * does: status, order services, staff earnings. The caller holds the booking lock and
   * publishes BOOKING_STATUS_CHANGED after commit.
   */
  async completeInTransaction(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<BookingWithItems> {
    const result = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: BookingStatus.COMPLETED,
        ...NO_CLIENT_NOTICE,
      },
      include: bookingWithItemsInclude,
    });
    await this.syncCompletion(result, actor, tx);
    return result;
  }

  async completeElapsed(now = new Date()): Promise<number> {
    const due = await this.db.booking.findMany({
      where: {
        endAt: { lte: now },
        status: { in: [...AUTO_COMPLETABLE_STATUSES] },
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: bookingWithItemsInclude,
    });

    const cutoffs = await this.locationService.getAutomaticProcessingCutoffs([
      ...new Set(due.map((booking) => booking.locationId)),
    ]);
    let completed = 0;
    const actor: AuditActor = { name: 'System', role: AuditActorRole.SYSTEM };

    for (const booking of due) {
      if (!cutoffs.has(booking.locationId)) continue;
      const cutoff = cutoffs.get(booking.locationId);
      if (cutoff && booking.startAt <= cutoff) continue;
      const updated = { ...booking, status: BookingStatus.COMPLETED };
      const didComplete = await this.db.$transaction(async (tx) => {
        if (
          !(await this.locationService.acquireActiveOperationLock(
            booking.locationId,
            tx,
          ))
        )
          return false;
        const { count } = await tx.booking.updateMany({
          where: {
            id: booking.id,
            status: { in: [...AUTO_COMPLETABLE_STATUSES] },
            deletedAt: null,
            updatedAt: booking.updatedAt,
            endAt: { lte: now },
            location: automaticProcessingLocationWhere(booking.startAt),
          },
          data: { status: BookingStatus.COMPLETED },
        });
        if (count === 0) return false;
        const order = await this.orders.syncCompletedBooking(
          updated,
          actor,
          tx,
        );
        await this.staffEarnings.recordForCompletedBooking(updated, tx, order);
        await this.staffEarnings.syncForCompletedBooking(
          updated,
          actor,
          tx,
          order,
        );
        return true;
      });
      if (!didComplete) continue;
      this.events.audit({
        locationId: booking.locationId,
        entityId: booking.id,
        eventType: AuditEvent.BOOKING_STATUS_CHANGED,
        actionType: AuditActionType.MODIFY,
        actor,
        payload: { from: booking.status, to: BookingStatus.COMPLETED },
      });
      completed += 1;
    }

    return completed;
  }

  async cancel(
    booking: BookingWithItems,
    actor: AuditActor,
    cancelledBy: CancelledBy,
    dto: CancelBookingDto,
  ): Promise<Booking> {
    return this.executeCancellation(booking, cancelledBy, dto.reason, actor);
  }

  async cancelByClient(
    booking: BookingWithItems,
    dto: CancelBookingDto,
  ): Promise<Booking> {
    if (booking.status === BookingStatus.CANCELLED)
      throw new AppException(
        ErrorCode.BOOKING_ALREADY_CANCELLED,
        HttpStatus.CONFLICT,
      );
    assertClientCanManageBooking(booking);
    const actor: AuditActor = {
      name: `${booking.clientFirstName} ${booking.clientLastName}`,
      role: AuditActorRole.CLIENT,
    };
    return this.executeCancellation(
      booking,
      CancelledBy.CLIENT,
      dto.reason,
      actor,
    );
  }

  async delete(booking: BookingWithItems, actor: AuditActor): Promise<void> {
    let removedDraftProductItems: Record<string, unknown>[] = [];
    await this.db.$transaction(async (tx) => {
      await this.write.lockUnchangedBooking(tx, booking);
      // Deleting fixes a mistake; money on record is voided or refunded first. Only writes
      // that lock the booking raise the paid amount, so it cannot grow before commit.
      const order = await this.orders.findBookingOrder(booking, tx);
      if (order && (await this.payments.paidAmount(tx, order.id)).gt(0))
        throw new AppException(
          ErrorCode.BOOKING_HAS_PAYMENTS,
          HttpStatus.CONFLICT,
        );
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          deletedAt: new Date(),
          ...NO_CLIENT_NOTICE,
        },
      });
      await this.notifications.cancelPendingForBooking(booking.id, tx);
      await this.calendar.deleteBookingEvents(
        booking.items.flatMap((item) =>
          item.calendarEventId ? [item.calendarEventId] : [],
        ),
        tx,
      );
      if (booking.status === BookingStatus.COMPLETED) {
        await this.orders.reverseCompletedBookingServices(booking, tx);
        await this.staffEarnings.reverseForBooking(booking, null, actor, tx);
      } else {
        removedDraftProductItems =
          await this.orders.removeDraftProductsForBooking(booking, tx);
      }
    });
    this.events.audit({
      locationId: booking.locationId,
      entityId: booking.id,
      eventType: AuditEvent.BOOKING_DELETED,
      actionType: AuditActionType.DELETE,
      actor,
      payload: {
        serviceTitles: booking.items
          .map((item) => item.serviceTitle)
          .join(', '),
        removedDraftProductItems,
      },
    });
    this.logger.log(
      `booking deleted: id=${booking.id} locationId=${booking.locationId}`,
    );
    this.events.notifyStaffOfChange(booking.id, booking, actor);
  }

  private async syncCompletion(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const order = await this.orders.syncCompletedBooking(booking, actor, tx);
    await this.staffEarnings.recordForCompletedBooking(booking, tx, order);
    await this.staffEarnings.syncForCompletedBooking(booking, actor, tx, order);
  }

  private optionalReason(reason?: string | null): string | null {
    const text = reason?.trim() ?? '';
    return text || null;
  }

  private async executeCancellation(
    booking: BookingWithItems,
    cancelledBy: CancelledBy,
    reason: string | undefined,
    actor: AuditActor,
  ): Promise<BookingWithItems> {
    if (booking.status === BookingStatus.CANCELLED) {
      throw new AppException(
        ErrorCode.BOOKING_ALREADY_CANCELLED,
        HttpStatus.CONFLICT,
      );
    }
    const storedReason = this.optionalReason(reason);
    let removedDraftProductItems: Record<string, unknown>[] = [];
    // Staff cancellations wait out the undo window like other staff changes.
    const staffNotice =
      cancelledBy === CancelledBy.STAFF
        ? {
            emailEnabled: (
              await this.clientNotifications.emailSettings(booking.locationId)
            ).staffCancelled,
            timezone: (await this.locationService.getLocale(booking.locationId))
              .timezone,
          }
        : null;
    const updated = await this.db.$transaction(async (tx) => {
      const notice = await this.write.lockUnchangedBooking(tx, booking);
      if (cancelledBy === CancelledBy.CLIENT)
        assertClientCanManageBooking(booking);
      const now = new Date();
      const result = await tx.booking.update({
        where: { id: booking.id },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledBy,
          cancelledAt: new Date(),
          cancellationReason: storedReason,
          ...(staffNotice
            ? staffCancelClientNotice(
                { ...booking, ...notice },
                staffNotice.emailEnabled,
                now,
                clientNoticeSendAt(now, staffNotice.timezone),
              )
            : NO_CLIENT_NOTICE),
          items: { updateMany: { where: {}, data: { calendarEventId: null } } },
        },
        include: bookingWithItemsInclude,
      });
      // Older pending emails would contradict the cancellation.
      await this.notifications.cancelPendingForBooking(booking.id, tx);
      await this.calendar.deleteBookingEvents(
        booking.items.flatMap((item) =>
          item.calendarEventId ? [item.calendarEventId] : [],
        ),
        tx,
      );
      if (booking.status === BookingStatus.COMPLETED) {
        await this.orders.reverseCompletedBookingServices(result, tx);
        await this.staffEarnings.reverseForBooking(
          result,
          storedReason,
          actor,
          tx,
        );
      } else {
        removedDraftProductItems =
          await this.orders.removeDraftProductsForBooking(result, tx);
      }
      return result;
    });
    this.events.audit({
      locationId: booking.locationId,
      entityId: booking.id,
      eventType: AuditEvent.BOOKING_CANCELLED,
      actionType: AuditActionType.MODIFY,
      actor,
      payload: {
        cancelledBy,
        reason: storedReason ?? undefined,
        removedDraftProductItems,
      },
    });
    this.logger.log(
      `booking cancelled: id=${booking.id} locationId=${booking.locationId} cancelledBy=${cancelledBy}`,
    );
    if (cancelledBy === CancelledBy.CLIENT)
      this.events.notifyStaffOfClient(booking.id, StaffBookingAction.CANCELLED);
    else this.events.notifyStaffOfChange(booking.id, booking, actor);
    return updated;
  }
}
