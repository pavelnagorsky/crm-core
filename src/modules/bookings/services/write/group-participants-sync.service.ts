import { Injectable, Logger } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { GroupSessionsFacade } from '../../../group-sessions/group-sessions.facade.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { BookingEventOrigin } from '../../enums/booking-event-origin.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ACTIVE_BOOKING_STATUSES } from '../../rules/booking-cron.rules.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingWriteLockService } from '../booking-write-lock.service.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { GroupSeatsService } from './group-seats.service.js';

/** The booking or the session changed while the booking was being synced: read both again. */
const CHANGED_MEANWHILE: readonly string[] = [
  ErrorCode.BOOKING_CONCURRENT_UPDATE.code,
  ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE.code,
  ErrorCode.BOOKING_ALREADY_CANCELLED.code,
];
const ATTEMPTS = 3;

/**
 * Brings the active bookings of a group session to its state (docs/companies-groups-tech.md, 8.1):
 * the time and the staff member of the session, or cancelled with it. It goes by the state, not by
 * the event: any order or repeat of events ends the same. One transaction per booking, the price
 * the client agreed to stays.
 */
@Injectable()
export class GroupParticipantsSyncService {
  private readonly logger = new Logger(GroupParticipantsSyncService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly sessions: GroupSessionsFacade,
    private readonly seats: GroupSeatsService,
    private readonly repricing: BookingRepricingService,
    private readonly write: BookingWriteLockService,
    private readonly lifecycle: BookingLifecycleService,
    private readonly orders: OrdersFacade,
    private readonly events: BookingEventsService,
  ) {}

  /** Returns how many bookings were behind. A booking that fails does not stop the others. */
  async syncSession(sessionId: string): Promise<number> {
    const session = await this.sessions.find(sessionId);
    if (!session) return 0;
    const behind = await this.db.booking.findMany({
      where: this.behind(session),
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const failures: unknown[] = [];
    for (const { id } of behind)
      try {
        await this.syncBooking(id);
      } catch (error) {
        this.logger.error(
          `participant not synced: bookingId=${id} sessionId=${sessionId}`,
          error instanceof Error ? error.stack : String(error),
        );
        failures.push(error);
      }
    // The queue tries again; what is synced already is not behind any more.
    if (failures.length > 0)
      throw new AggregateError(failures, `Session ${sessionId} is not synced`);
    return behind.length;
  }

  /**
   * Sessions with active bookings that are behind: the hourly check of the events.
   * Exception to domain ownership (CLAUDE.md): it joins `GroupSession` itself. Plan 8.1
   * (docs/companies-groups-tech.md) asks for the behind check as one indexed comparison
   * `Booking.groupSessionVersion <> GroupSession.version`; through the facade it would read every
   * session with active bookings. Read-only, no lock.
   */
  async sessionsBehind(): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT s."id"
      FROM "Booking" b
      JOIN "GroupSession" s ON s."id" = b."groupSessionId"
      WHERE b."deletedAt" IS NULL
        AND b."status" IN ('PENDING', 'CONFIRMED')
        AND (s."status" = 'CANCELLED' OR b."groupSessionVersion" <> s."version")`;
    return rows.map((row) => row.id);
  }

  private async syncBooking(bookingId: string): Promise<void> {
    for (let attempt = 1; ; attempt++)
      try {
        return await this.syncOnce(bookingId);
      } catch (error) {
        const again =
          error instanceof AppException &&
          CHANGED_MEANWHILE.includes(error.errorCode) &&
          attempt < ATTEMPTS;
        if (!again) throw error;
      }
  }

  private async syncOnce(bookingId: string): Promise<void> {
    const old = await this.db.booking.findUnique({
      where: { id: bookingId },
      include: bookingWithItemsInclude,
    });
    if (!old?.groupSessionId) return;
    const session = await this.sessions.find(old.groupSessionId);
    if (!session) return;
    if (old.deletedAt || !ACTIVE_BOOKING_STATUSES.includes(old.status as never))
      return;
    const origin = session.changedWithSeries
      ? BookingEventOrigin.SERIES
      : BookingEventOrigin.SESSION;
    if (session.status === GroupSessionStatus.CANCELLED)
      return this.lifecycle.cancelWithSession(
        old,
        session.cancellationReason,
        origin,
      );
    if (old.groupSessionVersion === session.version) return;
    await this.follow(old, session, origin);
  }

  private async follow(
    old: BookingWithItems,
    prepared: GroupSession,
    origin: BookingEventOrigin,
  ): Promise<void> {
    const items = await this.seats.lineAt(old.items, prepared);
    const repricing = await this.repricing.planSessionSync(old, items);
    const priceWrite = this.repricing.bookingWrite(repricing);
    await withTransactionRetry('booking.follow-session', () =>
      this.db.$transaction(
        async (tx) => {
          await this.repricing.holdLimits(tx, old, repricing);
          const session = await this.seats.lockPrepared(tx, prepared);
          await this.write.lockUnchangedBooking(tx, old);
          const schedule = await this.seats.placeLine(
            tx,
            old.id,
            items,
            session,
          );
          const updated = await tx.booking.update({
            where: { id: old.id },
            data: { ...priceWrite, ...schedule },
            include: bookingWithItemsInclude,
          });
          await this.events.edited(
            tx,
            old,
            updated,
            SYSTEM_ACTOR,
            null,
            origin,
          );
          await this.orders.repriceBookingDrafts(updated, tx);
        },
        { maxWait: 5_000, timeout: 30_000 },
      ),
    );
  }

  private behind(session: GroupSession): Prisma.BookingWhereInput {
    return {
      groupSessionId: session.id,
      deletedAt: null,
      status: { in: [...ACTIVE_BOOKING_STATUSES] },
      ...(session.status === GroupSessionStatus.SCHEDULED && {
        groupSessionVersion: { not: session.version },
      }),
    };
  }
}
