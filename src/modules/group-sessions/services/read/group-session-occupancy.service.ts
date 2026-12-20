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
    return (tx ?? this.db).groupSession.findMany({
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
      select: { id: true, staffId: true, startAt: true, endAt: true },
    });
  }
}
