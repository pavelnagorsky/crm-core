import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Booking, CancelledBy, Prisma } from '@prisma/client';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  AUTOMATIC_LOCATION_WHERE,
  automaticProcessingLocationWhere,
} from '../../../../shared/database/fragments/active-business.where.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PaymentsFacade } from '../../../payments/payments.facade.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { elapsedBookingSelect } from '../../constants/elapsed-booking.select.js';
import { CancelBookingDto } from '../../dto/cancel-booking.dto.js';
import { CancellationInitiator } from '../../enums/cancellation-initiator.enum.js';
import { UpdateBookingStatusDto } from '../../dto/update-booking-status.dto.js';
import { BookingEventOrigin } from '../../enums/booking-event-origin.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ElapsedBooking } from '../../interfaces/elapsed-booking.interface.js';
import { canHaveStatus } from '../../rules/booking-initial-status.rules.js';
import {
  ACTIVE_BOOKING_STATUSES,
  AUTO_COMPLETABLE_STATUSES,
  CRON_BATCH_SIZE,
} from '../../rules/booking-cron.rules.js';
import { isSessionParticipant } from '../../rules/group-participant.rules.js';
import { assertClientCanManageBooking } from '../../rules/booking-client.rules.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';
import { BookingStatusStepWriter } from './booking-status-step.writer.js';
import { GroupSeatsService } from './group-seats.service.js';

@Injectable()
export class BookingLifecycleService {
  private readonly logger = new Logger(BookingLifecycleService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly locationService: LocationService,
    private readonly orders: OrdersFacade,
    private readonly write: BookingWriteLockService,
    private readonly events: BookingEventsService,
    private readonly reschedule: BookingRescheduleService,
    private readonly payments: PaymentsFacade,
    private readonly statusSteps: BookingStatusStepWriter,
    private readonly seats: GroupSeatsService,
  ) {}

  /** A status set by staff; only staff confirm a booking. */
  async updateStatus(
    old: BookingWithItems,
    actor: AuditActor,
    dto: UpdateBookingStatusDto,
  ): Promise<BookingWithItems> {
    const { locationId, id: bookingId } = old;
    // The same status again changes nothing: no write, no event.
    if (dto.status === old.status) return old;
    // As on creation: only a visit that has begun can be completed or be a no-show.
    if (!canHaveStatus(dto.status, old.startAt, actionNow()))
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
    const updated = await withTransactionRetry('booking.status', () =>
      this.db.$transaction(async (tx) => {
        const active = ACTIVE_BOOKING_STATUSES.includes(dto.status);
        // Lock order: the location (0), the session (3a), the booking (4).
        if (active) await this.locationService.lockActive(tx, locationId);
        // A restored participant takes the seats again, at the time the session has now.
        const session =
          old.status === BookingStatus.CANCELLED && isSessionParticipant(old)
            ? await this.seats.holdRestored(tx, old, dto.allowOverbook === true)
            : null;
        await this.write.lockUnchangedBooking(tx, old);
        // A restored visit takes its time again: it must still be free.
        if (active && old.status === BookingStatus.CANCELLED && !session)
          await this.reschedule.assertRestorable(old, tx);
        const schedule = session
          ? await this.seats.placeLine(
              tx,
              old.id,
              await this.seats.lineAt(old.items, session, tx),
              session,
            )
          : {};
        const result = await tx.booking.update({
          where: { id: bookingId },
          data: {
            ...schedule,
            status: dto.status,
            ...(old.status === BookingStatus.CANCELLED
              ? {
                  cancelledAt: null,
                  cancelledBy: null,
                  cancellationInitiator: null,
                  cancellationReason: null,
                }
              : {}),
          },
          include: bookingWithItemsInclude,
        });
        await this.statusSteps.write(tx, bookingId, dto.status, actor);
        await this.events.statusChanged(
          tx,
          old,
          dto.status,
          actor,
          reversalReason,
          this.optionalReason(dto.payrollNote),
        );
        // The visit order goes last: a new one takes the brand's order number, whose counter row
        // stays locked until commit and holds back every other sale of the brand.
        await this.orders.syncForBooking(tx, result, actor);
        return result;
      }),
    );
    this.logger.log(
      `booking status: id=${bookingId} locationId=${old.locationId} from=${old.status} to=${dto.status}`,
    );
    return updated;
  }

  /**
   * Completes a PENDING or CONFIRMED visit inside the caller's transaction, as PATCH status
   * does: status, order services and `BookingCompleted` (payroll follows the event). The caller holds the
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
      },
      include: bookingWithItemsInclude,
    });
    await this.statusSteps.write(
      tx,
      booking.id,
      BookingStatus.COMPLETED,
      actor,
    );
    await this.events.completed(
      tx,
      booking,
      booking.status as BookingStatus,
      actor,
    );
    // The visit order after the history: a new one locks the brand's order counter until commit.
    await this.orders.syncForBooking(tx, result, actor);
    this.logger.log(
      `booking status: id=${booking.id} locationId=${booking.locationId} from=${booking.status} to=${BookingStatus.COMPLETED} (payment)`,
    );
    return result;
  }

  /**
   * Completes CONFIRMED visits that have ended, in pages of `CRON_BATCH_SIZE` by end time. Each
   * visit has its own transaction: one that fails is logged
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
          location: AUTOMATIC_LOCATION_WHERE,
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
        // A location closed since the select is skipped, not an error.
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
        await this.statusSteps.write(
          tx,
          booking.id,
          BookingStatus.COMPLETED,
          actor,
        );
        await this.events.completed(
          tx,
          booking,
          booking.status as BookingStatus,
          actor,
        );
        // The visit order after the history: a new one locks the brand's order counter until commit.
        await this.orders.syncForBooking(tx, updated, actor);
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
    return this.executeCancellation(
      booking,
      cancelledBy,
      dto.initiator ?? CancellationInitiator.SALON,
      dto.reason,
      actor,
      this.optionalReason(dto.payrollNote),
    );
  }

  /** The group session of the booking was cancelled (GroupParticipantsSyncService). */
  async cancelWithSession(
    booking: BookingWithItems,
    reason: string | null,
    origin: BookingEventOrigin,
  ): Promise<void> {
    await this.executeCancellation(
      booking,
      CancelledBy.STAFF,
      CancellationInitiator.SALON,
      reason ?? undefined,
      SYSTEM_ACTOR,
      null,
      origin,
    );
  }

  /** The client left the series of the session (GroupSeriesEnrollmentService). */
  async cancelForLeft(
    booking: BookingWithItems,
    actor: AuditActor,
  ): Promise<void> {
    await this.executeCancellation(
      booking,
      CancelledBy.STAFF,
      CancellationInitiator.SALON,
      undefined,
      actor,
      null,
      BookingEventOrigin.SERIES_MEMBER,
    );
  }

  async cancelByClient(
    booking: BookingWithItems,
    dto: CancelBookingDto,
  ): Promise<BookingWithItems> {
    const actor: AuditActor = {
      name: `${booking.clientFirstName} ${booking.clientLastName}`,
      role: AuditActorRole.CLIENT,
    };
    return this.executeCancellation(
      booking,
      CancelledBy.CLIENT,
      CancellationInitiator.CLIENT,
      dto.reason,
      actor,
    );
  }

  async delete(
    booking: BookingWithItems,
    actor: AuditActor,
    payrollNote: string | null = null,
  ): Promise<void> {
    await withTransactionRetry('booking.delete', () =>
      this.db.$transaction(async (tx) => {
        await this.write.lockUnchangedBooking(tx, booking);
        // Deleting fixes a mistake; money on record is voided or refunded first. Only writes
        // that lock the booking raise the paid amount, so it cannot grow before commit.
        const order = await this.orders.findBookingOrder(booking, tx);
        if (order && (await this.payments.paidAmount(tx, order.id)).gt(0))
          throw new AppException(
            ErrorCode.BOOKING_HAS_PAYMENTS,
            HttpStatus.CONFLICT,
          );
        const deleted = await tx.booking.update({
          where: { id: booking.id },
          data: {
            deletedAt: actionNow(),
          },
          include: bookingWithItemsInclude,
        });
        const removedDraftProductItems = await this.orders.syncForBooking(
          tx,
          deleted,
          actor,
        );
        await this.events.deleted(
          tx,
          booking,
          actor,
          removedDraftProductItems,
          this.optionalReason(payrollNote),
        );
      }),
    );
    this.logger.log(
      `booking deleted: id=${booking.id} locationId=${booking.locationId}`,
    );
  }

  private optionalReason(reason?: string | null): string | null {
    const text = reason?.trim() ?? '';
    return text || null;
  }

  private async executeCancellation(
    booking: BookingWithItems,
    cancelledBy: CancelledBy,
    initiator: CancellationInitiator,
    reason: string | undefined,
    actor: AuditActor,
    payrollNote: string | null = null,
    origin?: BookingEventOrigin,
  ): Promise<BookingWithItems> {
    if (booking.status === BookingStatus.CANCELLED) {
      throw new AppException(
        ErrorCode.BOOKING_ALREADY_CANCELLED,
        HttpStatus.CONFLICT,
      );
    }
    const storedReason = this.optionalReason(reason);
    const updated = await withTransactionRetry('booking.cancel', () =>
      this.db.$transaction(async (tx) => {
        await this.write.lockUnchangedBooking(tx, booking);
        // Checked under the booking lock: the deadline may pass while the request waits.
        if (cancelledBy === CancelledBy.CLIENT)
          assertClientCanManageBooking(
            booking,
            await this.locationService.getBookingSettings(
              booking.locationId,
              tx,
            ),
          );
        const result = await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: BookingStatus.CANCELLED,
            cancelledBy,
            cancellationInitiator: initiator,
            cancelledAt: actionNow(),
            cancellationReason: storedReason,
          },
          include: bookingWithItemsInclude,
        });
        const removedDraftProductItems = await this.orders.syncForBooking(
          tx,
          result,
          actor,
        );
        await this.statusSteps.write(
          tx,
          booking.id,
          BookingStatus.CANCELLED,
          actor,
        );
        await this.events.cancelled(
          tx,
          booking,
          actor,
          cancelledBy,
          storedReason,
          removedDraftProductItems,
          payrollNote,
          initiator,
          origin,
        );
        return result;
      }),
    );
    this.logger.log(
      `booking cancelled: id=${booking.id} locationId=${booking.locationId} cancelledBy=${cancelledBy} initiator=${initiator}`,
    );
    return updated;
  }
}
