import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, Prisma } from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { SeatsAvailability } from './interfaces/seats-availability.interface.js';
import { SessionAttention } from './interfaces/session-attention.interface.js';
import { SessionForPayroll } from './interfaces/session-for-payroll.interface.js';
import { seatsAvailability } from './rules/seats.rules.js';
import { GroupSessionAttentionService } from './services/read/group-session-attention.service.js';
import { GroupSessionLocks } from './services/write/group-session-locks.service.js';

/** What other modules take from group sessions. */
@Injectable()
export class GroupSessionsFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly locks: GroupSessionLocks,
    private readonly staffAttention: GroupSessionAttentionService,
  ) {}

  /** 404 GROUP_SESSION_NOT_FOUND for an unknown session or one of another location. */
  async forBooking(
    locationId: string,
    sessionId: string,
  ): Promise<GroupSession> {
    const session = await this.db.groupSession.findFirst({
      where: { id: sessionId, locationId },
    });
    if (!session)
      throw new AppException(
        ErrorCode.GROUP_SESSION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return session;
  }

  /** The session as it is now with the title of its service; null when unknown. */
  findForPayroll(
    tx: Prisma.TransactionClient,
    sessionId: string,
  ): Promise<SessionForPayroll | null> {
    return tx.groupSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        locationId: true,
        staffId: true,
        startAt: true,
        status: true,
        service: { select: { title: true } },
      },
    });
  }

  /**
   * Step 3a of the lock order (CLAUDE.md): the sessions FOR UPDATE by start time and id, read
   * again. Every write that takes or frees seats by a decision holds this lock.
   */
  lockForSeats(
    tx: Prisma.TransactionClient,
    sessionIds: readonly string[],
  ): Promise<GroupSession[]> {
    return this.locks.lockSessions(tx, sessionIds);
  }

  /** Future sessions whose staff member is busy, dismissed or no longer performs the service. */
  attention(
    locationId: string,
    timezone: string,
    now: Date,
  ): Promise<SessionAttention> {
    return this.staffAttention.read(locationId, timezone, now);
  }

  /** Free seats of a session with `taken` seats in its active bookings. */
  availability(session: GroupSession, taken: number): SeatsAvailability {
    return seatsAvailability({
      seats: session.seats,
      taken,
      waiting: 0,
      cutoffPassed: false,
    });
  }
}
