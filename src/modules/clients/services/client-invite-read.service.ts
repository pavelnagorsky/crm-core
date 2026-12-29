import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientInviteCandidate } from '../interfaces/client-invite-candidate.interface.js';

/** The freshest ones are enough: the person writes to a few of them. */
const CANDIDATES = 3000;

const candidateSelect = {
  id: true,
  firstName: true,
  lastName: true,
  activity: true,
} satisfies Prisma.ClientSelect;

type CandidateRow = Prisma.ClientGetPayload<{ select: typeof candidateSelect }>;

/** Clients as «Кого позвать» of the team bot reads them, over the client activity read model. Read only. */
@Injectable()
export class ClientInviteReadService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Clients whose last visit was at the location on `since` or later, by one of these people, not banned and not opted
   * out of mailings. Whether they have a booking ahead the bookings tell.
   */
  async candidates(
    { locationId, brandId }: { locationId: string; brandId: string },
    staffIds: string[],
    since: string,
  ): Promise<ClientInviteCandidate[]> {
    if (!staffIds.length) return [];
    const rows = await this.db.client.findMany({
      where: {
        brandId,
        bannedAt: null,
        mailingsOptOutAt: null,
        activity: {
          lastVisitLocationId: locationId,
          lastVisitDay: { gte: TimeUtils.dateOnly(since) },
          OR: [
            { favouriteStaffId: { in: staffIds } },
            { lastStaffId: { in: staffIds } },
          ],
        },
      },
      select: candidateSelect,
      orderBy: { activity: { lastVisitAt: 'desc' } },
      take: CANDIDATES,
    });
    return rows.flatMap((row) => candidateOf(row) ?? []);
  }

  /** Null: no visits yet. */
  async find(clientId: string): Promise<ClientInviteCandidate | null> {
    const row = await this.db.client.findUnique({
      where: { id: clientId },
      select: candidateSelect,
    });
    return row && candidateOf(row);
  }
}

function candidateOf({
  activity,
  ...client
}: CandidateRow): ClientInviteCandidate | null {
  if (!activity?.lastVisitDay) return null;
  const { visitsCount, avgIntervalDays, favouriteStaffId, lastStaffId } =
    activity;
  return {
    ...client,
    visitsCount,
    avgIntervalDays,
    favouriteStaffId,
    lastStaffId,
    lastVisitDay: TimeUtils.dateOnlyStr(activity.lastVisitDay),
  };
}
