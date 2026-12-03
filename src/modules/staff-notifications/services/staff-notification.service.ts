import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StaffNotification,
  StaffNotificationEvent,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNotificationCursor } from '../interfaces/staff-notification-cursor.interface.js';
import { StaffNotificationDraft } from '../interfaces/staff-notification-draft.interface.js';
import { StaffNotificationPayload } from '../interfaces/staff-notification-payload.interface.js';
import { StaffNotificationUnread } from '../interfaces/staff-notification-unread.interface.js';

type Db = Prisma.TransactionClient;

/** Owns StaffNotification: the bell feed and its delivery state. */
@Injectable()
export class StaffNotificationService {
  constructor(private readonly db: DatabaseService) {}

  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.$transaction(work);
  }

  /** Changes of one booking fold one after another, not side by side. */
  async lockBooking(bookingId: string, tx: Db): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`staff-notice:${bookingId}`}))`;
  }

  createDrafts(
    draft: StaffNotificationDraft,
    userIds: string[],
    deliverAt: Date,
    tx: Db,
  ): Promise<StaffNotification[]> {
    return tx.staffNotification.createManyAndReturn({
      data: userIds.map((userId) => ({
        userId,
        locationId: draft.locationId,
        event: draft.event,
        byClient: draft.byClient,
        bookingId: draft.bookingId,
        reviewId: draft.reviewId,
        payload: toJson(draft.payload),
        deliverAt,
      })),
    });
  }

  /** Undelivered colleague-change rows of the booking, one per person at most. */
  findWaitingChanges(
    bookingId: string,
    userIds: string[],
    tx: Db,
  ): Promise<StaffNotification[]> {
    return tx.staffNotification.findMany({
      where: {
        bookingId,
        userId: { in: userIds },
        coalesce: true,
        deliveredAt: null,
      },
    });
  }

  createChange(
    userId: string,
    locationId: string,
    bookingId: string,
    baseline: StaffNoticeBaseline | null,
    deliverAt: Date,
    tx: Db,
  ): Promise<StaffNotification> {
    return tx.staffNotification.create({
      data: {
        userId,
        locationId,
        bookingId,
        coalesce: true,
        payload: {},
        baseline: baseline ? toJson(baseline) : Prisma.DbNull,
        deliverAt,
      },
    });
  }

  async postpone(ids: string[], deliverAt: Date, tx: Db): Promise<void> {
    if (!ids.length) return;
    await tx.staffNotification.updateMany({
      where: { id: { in: ids }, deliveredAt: null },
      data: { deliverAt },
    });
  }

  find(id: string): Promise<StaffNotification | null> {
    return this.db.staffNotification.findUnique({ where: { id } });
  }

  /**
   * Delivers the row unless it was delivered or postponed meanwhile (`deliverAt` is the one
   * read). False: someone else has it.
   */
  async markDelivered(
    row: StaffNotification,
    event: StaffNotificationEvent,
    payload: StaffNotificationPayload,
    emailed: boolean,
    now: Date,
    tx: Db,
  ): Promise<boolean> {
    const { count } = await tx.staffNotification.updateMany({
      where: { id: row.id, deliveredAt: null, deliverAt: row.deliverAt },
      data: {
        event,
        payload: toJson(payload),
        deliveredAt: now,
        emailedAt: emailed ? now : null,
      },
    });
    return count === 1;
  }

  /**
   * Takes an undelivered row out without showing it in the feed: the person wants the email only.
   * False: someone else has it.
   */
  async consume(row: StaffNotification, tx: Db): Promise<boolean> {
    const { count } = await tx.staffNotification.deleteMany({
      where: { id: row.id, deliveredAt: null, deliverAt: row.deliverAt },
    });
    return count === 1;
  }

  /** Drops an undelivered row that turned out to be about nothing. */
  async discard(row: StaffNotification): Promise<void> {
    await this.db.staffNotification.deleteMany({
      where: { id: row.id, deliveredAt: null, deliverAt: row.deliverAt },
    });
  }

  findOverdue(before: Date, take: number): Promise<StaffNotification[]> {
    return this.db.staffNotification.findMany({
      where: { deliveredAt: null, deliverAt: { lt: before } },
      orderBy: { deliverAt: 'asc' },
      take,
    });
  }

  async deleteCreatedBefore(before: Date): Promise<number> {
    const { count } = await this.db.staffNotification.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }

  /** Delivered rows of the person in the location, newest first, after the cursor. */
  feed(
    userId: string,
    locationId: string,
    cursor: StaffNotificationCursor | null,
    take: number,
  ): Promise<StaffNotification[]> {
    return this.db.staffNotification.findMany({
      where: {
        userId,
        locationId,
        deliveredAt: { not: null },
        ...(cursor && {
          OR: [
            { deliveredAt: { lt: cursor.deliveredAt } },
            { deliveredAt: cursor.deliveredAt, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  async unread(
    userId: string,
    locationIds: string[],
  ): Promise<StaffNotificationUnread[]> {
    if (!locationIds.length) return [];
    const rows = await this.db.staffNotification.groupBy({
      by: ['locationId'],
      where: {
        userId,
        locationId: { in: locationIds },
        deliveredAt: { not: null },
        readAt: null,
      },
      _count: { _all: true },
    });
    return rows.map((row) => ({
      locationId: row.locationId,
      count: row._count._all,
    }));
  }

  /** False when the person has no such delivered notification in the location. */
  async markRead(
    userId: string,
    locationId: string,
    id: string,
    now: Date,
  ): Promise<boolean> {
    const where = { id, userId, locationId, deliveredAt: { not: null } };
    const { count } = await this.db.staffNotification.updateMany({
      where: { ...where, readAt: null },
      data: { readAt: now },
    });
    if (count) return true;
    return (await this.db.staffNotification.count({ where })) > 0;
  }

  async markAllRead(
    userId: string,
    locationId: string,
    before: Date,
    now: Date,
  ): Promise<void> {
    await this.db.staffNotification.updateMany({
      where: {
        userId,
        locationId,
        deliveredAt: { not: null, lte: before },
        readAt: null,
      },
      data: { readAt: now },
    });
  }
}

function toJson(
  value: StaffNotificationPayload | StaffNoticeBaseline,
): Prisma.InputJsonObject {
  return value as unknown as Prisma.InputJsonObject;
}
