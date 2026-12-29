import { Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { SessionCancellation } from '../../interfaces/session-cancellation.interface.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';

/** Cancels locked sessions; their bookings are cancelled by the reaction of bookings. */
@Injectable()
export class GroupSessionCanceller {
  constructor(
    private readonly events: GroupSessionEventsService,
    private readonly db: DatabaseService,
  ) {}

  async cancel(
    sessions: readonly GroupSession[],
    cancellation: SessionCancellation,
  ): Promise<void> {
    requireTransaction();
    const { actor, reason, withSeries, freeDay, audit, now } = cancellation;
    for (const [index, { id }] of sessions.entries()) {
      const session = await this.db.groupSession.update({
        where: { id },
        data: {
          status: GroupSessionStatus.CANCELLED,
          cancelledAt: now,
          cancellationReason: reason,
          changedWithSeries: withSeries,
          ...(freeDay && { seriesDate: null }),
        },
      });
      await this.events.cancelled(session, actor, index === 0 ? audit : null);
    }
  }
}
