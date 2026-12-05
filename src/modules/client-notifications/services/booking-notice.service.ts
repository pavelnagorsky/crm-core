import { Injectable } from '@nestjs/common';
import { BookingClientNotice, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';

type Db = Prisma.TransactionClient;

/**
 * Owns `BookingClientNotice`: the pending notice of a staff change, one per booking. Each new
 * send time publishes a delayed `BookingNoticeDue`; an event whose time is no longer the
 * notice's sends nothing.
 */
@Injectable()
export class BookingNoticeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventPublisher,
  ) {}

  find(
    bookingId: string,
    db: Db = this.db,
  ): Promise<BookingClientNotice | null> {
    return db.bookingClientNotice.findUnique({ where: { bookingId } });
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

  /** Writes `next` in place of `current`, null removes the notice. */
  async save(
    tx: Db,
    booking: { id: string; locationId: string },
    current: BookingNoticeState | null,
    next: BookingNoticeState | null,
  ): Promise<void> {
    if (!next) {
      if (current)
        await tx.bookingClientNotice.deleteMany({
          where: { bookingId: booking.id },
        });
      return;
    }
    if (current && sameNotice(current, next)) return;
    const data = {
      type: next.type,
      sendAt: next.sendAt,
      fromStartAt: next.fromStartAt,
      fromTotal: next.fromTotal,
    };
    await tx.bookingClientNotice.upsert({
      where: { bookingId: booking.id },
      create: { bookingId: booking.id, ...data },
      update: data,
    });
    if (current?.sendAt.getTime() === next.sendAt.getTime()) return;
    await this.events.publish(tx, BookingNoticeDue, {
      locationId: booking.locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: AuditEntity.BOOKING, id: booking.id },
      data: { bookingId: booking.id, sendAt: next.sendAt.toISOString() },
      deliverAt: next.sendAt,
    });
  }

  async remove(tx: Db, bookingId: string): Promise<void> {
    await tx.bookingClientNotice.deleteMany({ where: { bookingId } });
  }
}

function sameNotice(a: BookingNoticeState, b: BookingNoticeState): boolean {
  return (
    a.type === b.type &&
    a.sendAt.getTime() === b.sendAt.getTime() &&
    a.fromStartAt?.getTime() === b.fromStartAt?.getTime() &&
    (a.fromTotal === null || b.fromTotal === null
      ? a.fromTotal === b.fromTotal
      : a.fromTotal.equals(b.fromTotal))
  );
}
