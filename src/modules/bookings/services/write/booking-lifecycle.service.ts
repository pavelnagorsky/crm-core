import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Booking, CancelledBy, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  ACTIVE_LOCATION_WHERE,
  automaticProcessingLocationWhere,
} from '../../../../shared/database/active-business.where.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { ClientNotificationsFacade } from '../../../client-notifications/client-notifications.facade.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PaymentsFacade } from '../../../payments/payments.facade.js';
import { StaffEarningsService } from '../../../payroll/earnings/services/staff-earnings.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { elapsedBookingSelect } from '../../constants/elapsed-booking.select.js';
import { CancelBookingDto } from '../../dto/cancel-booking.dto.js';
import { UpdateBookingStatusDto } from '../../dto/update-booking-status.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ElapsedBooking } from '../../interfaces/elapsed-booking.interface.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import {
  clientNoticeSendAt,
  NO_CLIENT_NOTICE,
  restoredClientNotice,
  staffCancelClientNotice,
} from '../../rules/booking-client-notice.rules.js';
import {
  ACTIVE_BOOKING_STATUSES,
  AUTO_COMPLETABLE_STATUSES,
  CRON_BATCH_SIZE,
} from '../../rules/booking-cron.rules.js';
import {
  assertClientCanConfirmBooking,
  assertClientCanManageBooking,
} from '../../rules/booking-client.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingClientLinkService } from './booking-client-link.service.js';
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
    private readonly clientLink: BookingClientLinkService,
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
    // The same status again changes nothing: no write, no event.
    if (dto.status === old.status) return old;
    // As on creation: only a visit that has begun can be completed or be a no-show.
    if (!canHaveStatus(dto.status, old.startAt, new Date()))
      throw new AppException(
        ErrorCode.BOOKING_STATUS_BEFORE_START,
        HttpStatus.BAD_REQUEST,
      );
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
      // A pending "awaiting confirmation" or reminder email would contradict the new status.
      await this.notifications.cancelPendingForBooking(bookingId, tx);
      if (dto.status === BookingStatus.COMPLETED) {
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
      await this.events.statusChanged(
        tx,
        old,
        dto.status,
        actor,
        reversalReason,
      );
      return result;
    });
    this.logger.log(
      `booking status: id=${bookingId} locationId=${old.locationId} from=${old.status} to=${dto.status}`,
    );
    return updated;
  }

  /**
   * Completes a PENDING or CONFIRMED visit inside the caller's transaction, as PATCH status
   * does: status, order services, staff earnings and `BookingCompleted`. The caller holds the
   * booking lock.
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
    await this.events.completed(
      tx,
      booking,
      booking.status as BookingStatus,
      actor,
    );
    this.logger.log(
      `booking status: id=${booking.id} locationId=${booking.locationId} from=${booking.status} to=${BookingStatus.COMPLETED} (payment)`,
    );
    return result;
  }

  /**
   * Completes CONFIRMED visits that have ended, in pages of `CRON_BATCH_SIZE` by end time. Each
   * visit has its own transaction: one that fails (a closed payroll period, any error) is logged
   * and left for the next run, the others are completed.
   */
  async completeElapsed(now = new Date()): Promise<number> {
    let completed = 0;
    let after: ElapsedBooking | null = null;
    for (;;) {
      const page: ElapsedBooking[] = await this.db.booking.findMany({
        where: {
          endAt: { lte: now },
          status: { in: [...AUTO_COMPLETABLE_STATUSES] },
          deletedAt: null,
          location: ACTIVE_LOCATION_WHERE,
          ...(after && {
            OR: [
              { endAt: { gt: after.endAt } },
              { endAt: after.endAt, id: { gt: after.id } },
            ],
          }),
        },
        select: elapsedBookingSelect,
        orderBy: [{ endAt: 'asc' }, { id: 'asc' }],
        take: CRON_BATCH_SIZE,
      });
      if (page.length === 0) break;
      const cutoffs = await this.locationService.getAutomaticProcessingCutoffs([
        ...new Set(page.map((booking) => booking.locationId)),
      ]);
      for (const booking of page) {
        if (!cutoffs.has(booking.locationId)) continue;
        const cutoff = cutoffs.get(booking.locationId);
        if (cutoff && booking.startAt <= cutoff) continue;
        if (await this.completeOneElapsed(booking, now)) completed += 1;
      }
      if (page.length < CRON_BATCH_SIZE) break;
      after = page[page.length - 1];
    }
    return completed;
  }

  /** False when the visit changed since the select or the location is closed; errors are logged. */
  private async completeOneElapsed(
    booking: ElapsedBooking,
    now: Date,
  ): Promise<boolean> {
    const actor = SYSTEM_ACTOR;
    try {
      return await this.db.$transaction(async (tx) => {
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
        const updated = await tx.booking.findUniqueOrThrow({
          where: { id: booking.id },
          include: bookingWithItemsInclude,
        });
        await this.syncCompletion(updated, actor, tx);
        await this.events.completed(
          tx,
          booking,
          booking.status as BookingStatus,
          actor,
        );
        return true;
      });
    } catch (error) {
      // Rolled back: the visit stays as it was and the next run tries again.
      this.logger.error(
        `Failed to complete an elapsed booking: bookingId=${booking.id} locationId=${booking.locationId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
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
      // A deleted first booking no longer acquires its client: the earliest one left does.
      if (booking.clientId)
        await this.clientLink.releaseAcquisition(
          booking.clientId,
          booking.id,
          tx,
        );
      await this.calendar.deleteBookingEvents(
        booking.items.flatMap((item) =>
          item.calendarEventId ? [item.calendarEventId] : [],
        ),
        tx,
      );
      if (booking.status === BookingStatus.COMPLETED) {
        await this.orders.reverseCompletedBookingServices(booking, tx);
        await this.staffEarnings.reverseForBooking(booking, null, actor, tx);
      }
      const removedDraftProductItems =
        booking.status === BookingStatus.COMPLETED
          ? []
          : await this.orders.removeDraftProductsForBooking(booking, tx);
      await this.events.deleted(tx, booking, actor, removedDraftProductItems);
    });
    this.logger.log(
      `booking deleted: id=${booking.id} locationId=${booking.locationId}`,
    );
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
      await this.events.cancelled(
        tx,
        booking,
        actor,
        cancelledBy,
        storedReason,
        removedDraftProductItems,
      );
      return result;
    });
    this.logger.log(
      `booking cancelled: id=${booking.id} locationId=${booking.locationId} cancelledBy=${cancelledBy}`,
    );
    return updated;
  }
}
