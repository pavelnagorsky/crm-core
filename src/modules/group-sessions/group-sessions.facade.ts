import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { OnlineSessionQuery } from './interfaces/online-session-query.interface.js';
import { SeatsInput } from './interfaces/seats-input.interface.js';
import { SeatsAvailability } from './interfaces/seats-availability.interface.js';
import { SessionAttention } from './interfaces/session-attention.interface.js';
import { SessionForPayroll } from './interfaces/session-for-payroll.interface.js';
import { SessionForOnline } from './interfaces/session-for-online.interface.js';
import { SessionWithService } from './interfaces/session-with-service.interface.js';
import { isWaitlistOpen } from './rules/waitlist.rules.js';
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

  /** The session as it is now; null when unknown. Pass `tx` inside a transaction that holds locks. */
  find(
    sessionId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<GroupSession | null> {
    return tx.groupSession.findUnique({ where: { id: sessionId } });
  }

  /** The session with the title of its service; throws for an unknown one. */
  findWithService(sessionId: string): Promise<SessionWithService> {
    return this.db.groupSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { service: { select: { title: true } } },
    });
  }

  /**
   * Scheduled sessions opened for guests, by start time. Whether the booking window is still open
   * for each is the caller's rule (`isSessionOpenOnline`).
   */
  listOpened(query: OnlineSessionQuery): Promise<SessionForOnline[]> {
    return this.listScheduled(query, { openedAt: { not: null } });
  }

  /** Scheduled sessions staff can move a booking to, opened or not, by start time. */
  listForStaff(query: OnlineSessionQuery): Promise<SessionForOnline[]> {
    return this.listScheduled(query, {});
  }

  private async listScheduled(
    { locationId, startAt, endAt, serviceId, staffId }: OnlineSessionQuery,
    where: Prisma.GroupSessionWhereInput,
  ): Promise<SessionForOnline[]> {
    const rows = await this.db.groupSession.findMany({
      where: {
        ...where,
        locationId,
        status: GroupSessionStatus.SCHEDULED,
        startAt: { gte: startAt, lt: endAt },
        ...(serviceId && { serviceId }),
        ...(staffId && { staffId }),
      },
      include: { staff: { select: { name: true } } },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(({ staff, ...session }) => ({
      ...session,
      staffName: staff.name,
    }));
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

  /** Free seats of a session with the seats its active bookings take and its waitlist asks for. */
  availability(
    session: GroupSession,
    { taken, waiting }: Pick<SeatsInput, 'taken' | 'waiting'>,
    waitlistCutoffMinutes: number,
    now: Date,
  ): SeatsAvailability {
    return seatsAvailability({
      seats: session.seats,
      taken,
      waiting,
      cutoffPassed: !isWaitlistOpen(session, waitlistCutoffMinutes, now),
    });
  }
}
