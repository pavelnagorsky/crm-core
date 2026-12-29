import { Injectable } from '@nestjs/common';
import { BookingClientNotice, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { advanceMark } from '../../domain-events/advance-mark.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';

/** What the client knows of a booking, as of a version of the booking. */
export interface KnownMark extends KnownBooking {
  version: number;
}

/**
 * Owns `BookingClientNotice`: what the client knows of a booking (`known*`, moved only forward by
 * version) and when to check and tell them more (`dueAt`, moved forward in time, see `planDue`). Each new
 * `dueAt` publishes a delayed `BookingNoticeDue`; an event whose time is no longer `dueAt` sends
 * nothing. Callers hold the subject lock of the booking.
 */
@Injectable()
export class BookingNoticeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventPublisher,
  ) {}

  find(bookingId: string): Promise<BookingClientNotice | null> {
    return this.db.bookingClientNotice.findUnique({ where: { bookingId } });
  }

  async findMany(
    bookingIds: readonly string[],
  ): Promise<Map<string, BookingClientNotice>> {
    if (!bookingIds.length) return new Map();
    const rows = await this.db.bookingClientNotice.findMany({
      where: { bookingId: { in: [...bookingIds] } },
    });
    return new Map(rows.map((row) => [row.bookingId, row]));
  }

  /**
   * A change of the booking wants the client checked not before `dueAt`. The time only moves
   * forward, so a series of changes in the window ends in one check after the last of them.
   * Publishes the delayed event when the time moved.
   *
   * `insteadOf`: the morning this check would wait for without the bot. A check planned for that morning moves back to
   * the night: the client has opened the bot since.
   */
  async planDue(
    booking: { id: string; locationId: string },
    dueAt: Date,
    { insteadOf }: { insteadOf?: Date } = {},
  ): Promise<void> {
    requireTransaction();
    const row = await this.find(booking.id);
    const planned = row?.dueAt?.getTime();
    if (
      planned !== undefined &&
      planned >= dueAt.getTime() &&
      planned !== insteadOf?.getTime()
    )
      return;
    await this.db.bookingClientNotice.upsert({
      where: { bookingId: booking.id },
      create: { bookingId: booking.id, dueAt },
      update: { dueAt },
    });
    await this.events.publish(BookingNoticeDue, {
      locationId: booking.locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: AuditEntity.BOOKING, id: booking.id },
      data: { bookingId: booking.id, sendAt: dueAt.toISOString() },
      deliverAt: dueAt,
    });
  }

  /**
   * The client now knows the booking as `known` (they saw it, or a message told them). Moves
   * only forward by version: the marks of different events can arrive in any order. True when
   * the mark moved.
   */
  advanceKnown(bookingId: string, known: KnownMark): Promise<boolean> {
    requireTransaction();
    const data = {
      knownStatus: known.status,
      knownStartAt: known.startAt,
      knownTotal: known.total,
      knownStaffIds: known.staffIds ?? Prisma.DbNull,
      knownVersion: known.version,
    };
    return advanceMark({
      create: () =>
        this.db.bookingClientNotice.createMany({
          data: [{ bookingId, ...data }],
          skipDuplicates: true,
        }),
      overwriteIfOlder: () =>
        this.db.bookingClientNotice.updateMany({
          where: {
            bookingId,
            OR: [
              { knownVersion: null },
              { knownVersion: { lt: known.version } },
            ],
          },
          data,
        }),
    });
  }

  /** Nothing is planned any more. */
  async clearDue(bookingId: string): Promise<void> {
    requireTransaction();
    await this.db.bookingClientNotice.updateMany({
      where: { bookingId },
      data: { dueAt: null },
    });
  }

  async remove(bookingId: string): Promise<void> {
    requireTransaction();
    await this.db.bookingClientNotice.deleteMany({ where: { bookingId } });
  }
}
