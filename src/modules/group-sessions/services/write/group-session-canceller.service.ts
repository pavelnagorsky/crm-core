import { Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { SessionCancellation } from '../../interfaces/session-cancellation.interface.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';

/** Cancels locked sessions; their bookings are cancelled by the reaction of bookings. */
@Injectable()
export class GroupSessionCanceller {
  constructor(private readonly events: GroupSessionEventsService) {}

  async cancel(
    tx: Prisma.TransactionClient,
    sessions: readonly GroupSession[],
    cancellation: SessionCancellation,
  ): Promise<void> {
    const { actor, reason, withSeries, freeDay, audit, now } = cancellation;
    for (const [index, { id }] of sessions.entries()) {
      const session = await tx.groupSession.update({
        where: { id },
        data: {
          status: GroupSessionStatus.CANCELLED,
          cancelledAt: now,
          cancellationReason: reason,
          changedWithSeries: withSeries,
          ...(freeDay && { seriesDate: null }),
        },
      });
      await this.events.cancelled(
        tx,
        session,
        actor,
        index === 0 ? audit : null,
      );
    }
  }
}
