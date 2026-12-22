import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';

/**
 * What the "any staff" rules read about staff: how busy a staff member is on a day and
 * when they last got a booking. A group session is one visit of its staff member, whoever
 * comes. The number of slots does not change the number of queries.
 */
@Injectable()
export class BookingStaffLoadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly groupSessions: GroupSessionOccupancyService,
  ) {}

  /**
   * Booking items per staff member and local day (YYYY-MM-DD) from `fromDate` to `toDate`
   * inclusive; a day with no items has no entry.
   */
  async dayLoads(
    locationId: string,
    staffIds: readonly string[],
    fromDate: string,
    toDate: string,
    timezone: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, Map<string, number>>> {
    const loads = new Map<string, Map<string, number>>();
    if (!staffIds.length) return loads;
    const from = TimeUtils.localToUtc(`${fromDate}T00:00:00`, timezone);
    const to = TimeUtils.localToUtc(
      `${TimeUtils.addDaysStr(toDate, 1)}T00:00:00`,
      timezone,
    );
    const [rows, sessions] = await Promise.all([
      (tx ?? this.db).bookingItem.groupBy({
        by: ['staffId', 'startAt'],
        where: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          staffId: { in: [...staffIds] },
          startAt: { gte: from, lt: to },
          booking: { groupSessionId: null },
        },
        _count: { id: true },
      }),
      this.groupSessions.listHeld(
        { locationId, staffIds, startAt: from, endAt: to },
        tx,
      ),
    ]);
    const add = (staffId: string, startAt: Date, count: number) => {
      const date = TimeUtils.zonedDateStr(startAt, timezone);
      const byDate = loads.get(staffId) ?? new Map<string, number>();
      byDate.set(date, (byDate.get(date) ?? 0) + count);
      loads.set(staffId, byDate);
    };
    for (const row of rows) add(row.staffId, row.startAt, row._count.id);
    for (const session of sessions)
      if (session.startAt >= from) add(session.staffId, session.startAt, 1);
    return loads;
  }

  /**
   * When each staff member last got a booking (booking creation time, epoch ms), one query.
   * Staff who never got one are absent. The "any staff" rule never gives out sessions, so a
   * booking of a participant does not move the turn.
   */
  async lastAssignedAt(
    locationId: string,
    staffIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, number>> {
    if (!staffIds.length) return new Map();
    const rows = await (tx ?? this.db).$queryRaw<
      Array<{ staffId: string; lastAssignedAt: Date }>
    >(
      Prisma.sql`
        SELECT bi."staffId" AS "staffId", MAX(b."createdAt") AS "lastAssignedAt"
        FROM "BookingItem" bi
        JOIN "Booking" b ON b."id" = bi."bookingId"
        WHERE bi."locationId" = ${locationId}
          AND bi."staffId" IN (${Prisma.join([...staffIds])})
          AND b."deletedAt" IS NULL
          AND b."groupSessionId" IS NULL
        GROUP BY bi."staffId"
      `,
    );
    return new Map(
      rows.map((row) => [row.staffId, row.lastAssignedAt.getTime()]),
    );
  }
}
