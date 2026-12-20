import { Injectable } from '@nestjs/common';
import { GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { HeldSessionQuery } from '../../interfaces/held-session-query.interface.js';
import { HeldSession } from '../../interfaces/held-session.interface.js';

/**
 * Time group sessions take, for the calendar's availability (docs/companies-groups-tech.md, 4.2).
 * Read-only, in its own module: calendar reads it while group-sessions imports calendar.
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
