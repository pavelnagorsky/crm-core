import { Injectable } from '@nestjs/common';
import {
  GroupSessionStatus,
  GroupWaitlistStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { HeldSessionQuery } from '../../interfaces/held-session-query.interface.js';
import { HeldSession } from '../../interfaces/held-session.interface.js';
import { ScheduledSession } from '../../interfaces/scheduled-session.interface.js';
import { SessionWaiting } from '../../interfaces/session-waiting.interface.js';
import { SessionStretch } from '../../interfaces/session-stretch.interface.js';
import {
  SCHEDULED_SESSION_SELECT,
  toScheduledSession,
} from '../../utils/scheduled-session-select.js';

/**
 * Time group sessions take, for availability, the calendar view and the load
 * (docs/companies-groups-tech.md, 4.2). Read-only, in its own module: calendar reads it while
 * group-sessions imports calendar.
 */
@Injectable()
export class GroupSessionOccupancyService {
  constructor(private readonly db: DatabaseService) {}

  /** Pass `tx` for the re-check under the staff-day locks: it must see fresh rows. */
  async listHeld(
    query: HeldSessionQuery,
    tx?: Prisma.TransactionClient,
  ): Promise<HeldSession[]> {
    if (query.staffIds.length === 0) return [];
    const rows = await (tx ?? this.db).groupSession.findMany({
      where: {
        locationId: query.locationId,
        staffId: { in: [...query.staffIds] },
        status: GroupSessionStatus.SCHEDULED,
        // (staffId, endAt) index: only sessions that end after the range starts are scanned.
        endAt: { gt: query.startAt },
        startAt: { lt: query.endAt },
        ...(query.excludeSessionIds?.length
          ? { id: { notIn: [...query.excludeSessionIds] } }
          : {}),
      },
      select: {
        id: true,
        staffId: true,
        startAt: true,
        endAt: true,
        service: { select: { title: true } },
      },
    });
    return rows.map(({ service, ...session }) => ({
      ...session,
      serviceTitle: service.title,
    }));
  }

  /**
   * Scheduled sessions that overlap any of the stretches, by start time, each once. Seats taken
   * come from BookingOccupancyService.sessionSeats.
   */
  async listScheduled(
    locationId: string,
    stretches: readonly SessionStretch[],
  ): Promise<ScheduledSession[]> {
    if (stretches.length === 0) return [];
    const rows = await this.db.groupSession.findMany({
      where: {
        locationId,
        status: GroupSessionStatus.SCHEDULED,
        OR: stretches.map(({ staffId, startAt, endAt }) => ({
          startAt: { lt: endAt },
          endAt: { gt: startAt },
          ...(staffId && { staffId }),
        })),
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: SCHEDULED_SESSION_SELECT,
    });
    return rows.map(toScheduledSession);
  }

  /**
   * Guests waiting for seats of these sessions; a session without them is absent. Pass `tx` under
   * the lock of the sessions (GroupSessionsFacade.lockForSeats).
   */
  async waiting(
    sessionIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, SessionWaiting>> {
    if (sessionIds.length === 0) return new Map();
    const rows = await (tx ?? this.db).groupWaitlistEntry.groupBy({
      by: ['sessionId'],
      where: {
        sessionId: { in: [...sessionIds] },
        status: GroupWaitlistStatus.WAITING,
      },
      _count: { _all: true },
      _sum: { seats: true },
    });
    return new Map(
      rows.map(({ sessionId, _count, _sum }) => [
        sessionId,
        { entries: _count._all, seats: _sum.seats ?? 0 },
      ]),
    );
  }

  /** Locations among `locationIds` with a scheduled session that has not started yet. */
  async locationIdsWithUpcoming(
    locationIds: readonly string[],
    now: Date,
  ): Promise<Set<string>> {
    if (locationIds.length === 0) return new Set();
    const rows = await this.db.groupSession.findMany({
      where: {
        locationId: { in: [...locationIds] },
        status: GroupSessionStatus.SCHEDULED,
        startAt: { gt: now },
      },
      distinct: ['locationId'],
      select: { locationId: true },
    });
    return new Set(rows.map((row) => row.locationId));
  }

  /** Scheduled sessions of the location that are not over yet. */
  countUpcoming(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    return tx.groupSession.count({
      where: {
        locationId,
        status: GroupSessionStatus.SCHEDULED,
        endAt: { gt: new Date() },
      },
    });
  }
}
