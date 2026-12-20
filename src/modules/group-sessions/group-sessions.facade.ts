import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, Prisma } from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { SeatsAvailability } from './interfaces/seats-availability.interface.js';
import { SessionForPayroll } from './interfaces/session-for-payroll.interface.js';
import { seatsAvailability } from './rules/seats.rules.js';
import { GroupSessionLocks } from './services/write/group-session-locks.service.js';

/** What bookings take from group sessions: a session, its lock and its free seats. */
@Injectable()
export class GroupSessionsFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly locks: GroupSessionLocks,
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
