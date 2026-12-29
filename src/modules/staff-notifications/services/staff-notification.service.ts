import { Injectable } from '@nestjs/common';
import {
  Prisma,
  StaffNotification,
  StaffNotificationKind,
} from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { BOOKING_CARD_KINDS } from '../rules/staff-notice-card.rules.js';
import { StaffNotificationAddressed } from '../interfaces/staff-notification-addressed.interface.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNotificationCursor } from '../interfaces/staff-notification-cursor.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';
import { StaffNotificationOrigin } from '../interfaces/staff-notification-origin.interface.js';
import { StaffNotificationPlace } from '../interfaces/staff-notification-place.interface.js';
import { StaffNotificationUnreadCounts } from '../interfaces/staff-notification-unread-counts.interface.js';

/** Owns StaffNotification: the bell feed and its delivery state. */
@Injectable()
export class StaffNotificationService {
  constructor(private readonly db: DatabaseService) {}

  transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.db.$transaction(work);
  }

  /** Changes of one booking fold one after another, not side by side. */
  lockBooking(bookingId: string): Promise<void> {
    return withSubjectLock({ type: AuditEntity.BOOKING, id: bookingId });
  }

  /**
   * Rows of one event, one per recipient with what they read. Only the rows created now are returned: a person has one
   * row of an event and a kind.
   */
  createRows(
    place: StaffNotificationPlace,
    origin: StaffNotificationOrigin,
    rows: StaffNotificationAddressed[],
    deliverAt: Date,
  ): Promise<StaffNotification[]> {
    requireTransaction();
    return this.db.staffNotification.createManyAndReturn({
      data: rows.map((row) => ({
        userId: row.userId,
        brandId: origin.brandId,
        locationId: place.locationId,
        kind: origin.kind,
        sourceEventId: origin.sourceEventId,
        byClient: origin.byClient,
        bookingId: place.bookingId,
        reviewId: place.reviewId,
        payload: toJson(row.data),
        link: toJson(row.link),
        deliverAt,
      })),
      skipDuplicates: true,
    });
  }

  /** Undelivered colleague-change rows of the booking, one per person at most. */
  findWaitingChanges(
    bookingId: string,
    userIds: string[],
  ): Promise<StaffNotification[]> {
    return this.db.staffNotification.findMany({
      where: {
        bookingId,
        userId: { in: userIds },
        coalesce: true,
        deliveredAt: null,
      },
    });
  }

  createChange(
    change: {
      userId: string;
      brandId: string;
      locationId: string;
      bookingId: string;
      sourceEventId: string;
      baseline: StaffNoticeBaseline | null;
      baselineVersion: number | null;
      link: StaffNotificationLink;
    },
    deliverAt: Date,
  ): Promise<StaffNotification> {
    requireTransaction();
    return this.db.staffNotification.create({
      data: {
        userId: change.userId,
        brandId: change.brandId,
        locationId: change.locationId,
        bookingId: change.bookingId,
        sourceEventId: change.sourceEventId,
        coalesce: true,
        payload: {},
        link: toJson(change.link),
        baseline: change.baseline ? toJson(change.baseline) : Prisma.DbNull,
        baselineVersion: change.baseline ? change.baselineVersion : null,
        deliverAt,
      },
    });
  }

  /**
   * The baseline is the state before the FIRST change. An event of a lower version than the one the
   * row has (or a row without one) takes the baseline over, whatever order the events came in.
   */
  async rebase(
    ids: string[],
    baseline: StaffNoticeBaseline,
    version: number,
  ): Promise<void> {
    requireTransaction();
    if (!ids.length) return;
    await this.db.staffNotification.updateMany({
      where: {
        id: { in: ids },
        deliveredAt: null,
        OR: [{ baselineVersion: null }, { baselineVersion: { gt: version } }],
      },
      data: { baseline: toJson(baseline), baselineVersion: version },
    });
  }

  async postpone(ids: string[], deliverAt: Date): Promise<void> {
    requireTransaction();
    if (!ids.length) return;
    await this.db.staffNotification.updateMany({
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
    kind: StaffNotificationKind,
    data: StaffNotificationData,
    emailed: boolean,
    now: Date,
  ): Promise<boolean> {
    requireTransaction();
    const { count } = await this.db.staffNotification.updateMany({
      where: { id: row.id, deliveredAt: null, deliverAt: row.deliverAt },
      data: {
        kind,
        payload: toJson(data),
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
  async consume(row: StaffNotification): Promise<boolean> {
    requireTransaction();
    const { count } = await this.db.staffNotification.deleteMany({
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

  async deleteCreatedBefore(before: Date): Promise<number> {
    const { count } = await this.db.staffNotification.deleteMany({
      where: { createdAt: { lt: before } },
    });
    return count;
  }

  /**
   * Delivered rows of the person in the location and of its brand, newest first, after the
   * cursor.
   */
  feed(
    userId: string,
    locationId: string,
    brandId: string,
    cursor: StaffNotificationCursor | null,
    take: number,
  ): Promise<StaffNotification[]> {
    return this.db.staffNotification.findMany({
      where: {
        ...inLocation(userId, locationId, brandId),
        deliveredAt: { not: null },
        ...(cursor && {
          AND: {
            OR: [
              { deliveredAt: { lt: cursor.deliveredAt } },
              { deliveredAt: cursor.deliveredAt, id: { lt: cursor.id } },
            ],
          },
        }),
      },
      orderBy: [{ deliveredAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  async unread(
    userId: string,
    locationIds: string[],
    brandIds: string[],
  ): Promise<StaffNotificationUnreadCounts> {
    const unread = { userId, deliveredAt: { not: null }, readAt: null };
    const [locations, brands] = await Promise.all([
      locationIds.length
        ? this.db.staffNotification.groupBy({
            by: ['locationId'],
            where: { ...unread, locationId: { in: locationIds } },
            _count: { _all: true },
          })
        : [],
      brandIds.length
        ? this.db.staffNotification.groupBy({
            by: ['brandId'],
            where: { ...unread, locationId: null, brandId: { in: brandIds } },
            _count: { _all: true },
          })
        : [],
    ]);
    return {
      byLocation: new Map(
        locations.flatMap((row) =>
          row.locationId ? [[row.locationId, row._count._all] as const] : [],
        ),
      ),
      byBrand: new Map(brands.map((row) => [row.brandId, row._count._all])),
    };
  }

  /** False when the person has no such delivered notification in the location or its brand. */
  async markRead(
    userId: string,
    locationId: string,
    brandId: string,
    id: string,
    now: Date,
  ): Promise<boolean> {
    const where = {
      id,
      ...inLocation(userId, locationId, brandId),
      deliveredAt: { not: null },
    };
    const { count } = await this.db.staffNotification.updateMany({
      where: { ...where, readAt: null },
      data: { readAt: now },
    });
    if (count) return true;
    return (await this.db.staffNotification.count({ where })) > 0;
  }

  /**
   * The person acted on the booking at `at`: what they had been told about it by then is read. What was told later
   * stays, so the order of the events does not matter.
   */
  async markBookingRead(
    userId: string,
    bookingId: string,
    at: Date,
  ): Promise<void> {
    requireTransaction();
    await this.db.staffNotification.updateMany({
      where: {
        userId,
        bookingId,
        kind: { in: BOOKING_CARD_KINDS },
        deliveredAt: { not: null, lte: at },
        readAt: null,
      },
      data: { readAt: at },
    });
  }

  /** Brand rows are read once: reading them in one location reads them in all. */
  async markAllRead(
    userId: string,
    locationId: string,
    brandId: string,
    before: Date,
    now: Date,
  ): Promise<void> {
    await this.db.staffNotification.updateMany({
      where: {
        ...inLocation(userId, locationId, brandId),
        deliveredAt: { not: null, lte: before },
        readAt: null,
      },
      data: { readAt: now },
    });
  }
}

/** Rows of the person shown in the location: its own and those of its brand. */
function inLocation(
  userId: string,
  locationId: string,
  brandId: string,
): Prisma.StaffNotificationWhereInput {
  return {
    userId,
    OR: [{ locationId }, { locationId: null, brandId }],
  };
}

function toJson(
  value: StaffNotificationData | StaffNotificationLink | StaffNoticeBaseline,
): Prisma.InputJsonObject {
  return value as unknown as Prisma.InputJsonObject;
}
