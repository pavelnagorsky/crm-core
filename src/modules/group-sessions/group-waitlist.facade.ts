import { HttpStatus, Injectable } from '@nestjs/common';
import {
  GroupSession,
  GroupSessionStatus,
  GroupWaitlistEntry,
  GroupWaitlistStatus,
  Prisma,
} from '@prisma/client';
import { requireTransaction } from '../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { WaitlistClose } from './interfaces/waitlist-close.interface.js';
import { WaitlistJoin } from './interfaces/waitlist-join.interface.js';
import { isWaitlistOpen, waitlistClosesAt } from './rules/waitlist.rules.js';
import { GroupSessionEventsService } from './services/events/group-session-events.service.js';
import { GroupSessionLocks } from './services/write/group-session-locks.service.js';

const IN_LINE = [
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.GroupWaitlistEntryOrderByWithRelationInput[];

/**
 * Owns the waitlist of sessions (docs/companies-groups-tech.md, 6.6). Who may join and how a guest
 * becomes a booking is decided by bookings. Every write holds the lock of the session (step 3a of
 * the lock order), so the line stands still while seats are given.
 */
@Injectable()
export class GroupWaitlistFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly locks: GroupSessionLocks,
    private readonly events: GroupSessionEventsService,
  ) {}

  /** Guests may join the line of the session and the system books them from it. */
  isOpen(
    session: Pick<GroupSession, 'startAt' | 'status'>,
    cutoffMinutes: number,
    now: Date,
  ): boolean {
    return isWaitlistOpen(session, cutoffMinutes, now);
  }

  /** When the line stops enrolling, while it is open; null once it is closed. */
  openUntil(
    session: Pick<GroupSession, 'startAt' | 'status'>,
    cutoffMinutes: number,
    now: Date,
  ): Date | null {
    return isWaitlistOpen(session, cutoffMinutes, now)
      ? waitlistClosesAt(session, cutoffMinutes)
      : null;
  }

  /** 404 WAITLIST_ENTRY_NOT_FOUND for an unknown entry or one of another session. */
  async inSession(
    sessionId: string,
    entryId: string,
  ): Promise<GroupWaitlistEntry> {
    const entry = await this.db.groupWaitlistEntry.findFirst({
      where: { id: entryId, sessionId },
    });
    if (!entry)
      throw new AppException(
        ErrorCode.WAITLIST_ENTRY_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return entry;
  }

  /** The session whose waitlist booked this booking; null when the waitlist did not. */
  async enrolledSessionId(bookingId: string): Promise<string | null> {
    const entry = await this.db.groupWaitlistEntry.findUnique({
      where: { bookingId },
      select: { sessionId: true },
    });
    return entry?.sessionId ?? null;
  }

  find(entryId: string): Promise<GroupWaitlistEntry | null> {
    return this.db.groupWaitlistEntry.findUnique({ where: { id: entryId } });
  }

  /** The entry a join request already made; null when none. */
  findByKey(
    locationId: string,
    idempotencyKey: string,
  ): Promise<GroupWaitlistEntry | null> {
    return this.db.groupWaitlistEntry.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
    });
  }

  /** The guests waiting, in line. */
  line(sessionId: string): Promise<GroupWaitlistEntry[]> {
    return this.db.groupWaitlistEntry.findMany({
      where: { sessionId, status: GroupWaitlistStatus.WAITING },
      orderBy: IN_LINE,
    });
  }

  /** Place of a waiting guest in line, from 1. */
  async position(entry: GroupWaitlistEntry): Promise<number> {
    const ahead = await this.db.groupWaitlistEntry.count({
      where: {
        sessionId: entry.sessionId,
        status: GroupWaitlistStatus.WAITING,
        OR: [
          { createdAt: { lt: entry.createdAt } },
          { createdAt: entry.createdAt, id: { lt: entry.id } },
        ],
      },
    });
    return ahead + 1;
  }

  /** The first in line; under the lock of the session. */
  first(sessionId: string): Promise<GroupWaitlistEntry | null> {
    return this.db.groupWaitlistEntry.findFirst({
      where: { sessionId, status: GroupWaitlistStatus.WAITING },
      orderBy: IN_LINE,
    });
  }

  /** The phone is already in line; under the lock of the session. */
  async hasPhone(sessionId: string, phone: string): Promise<boolean> {
    const found = await this.db.groupWaitlistEntry.findFirst({
      where: { sessionId, phone, status: GroupWaitlistStatus.WAITING },
      select: { id: true },
    });
    return found !== null;
  }

  /** At the end of the line; under the lock of the session. */
  add(join: WaitlistJoin): Promise<GroupWaitlistEntry> {
    requireTransaction();
    return this.db.groupWaitlistEntry.create({
      // The moment under the lock, not the start of the transaction: it is the place in line.
      data: { ...join, createdAt: new Date() },
    });
  }

  /** The guest has a booking now, made in the same transaction under the lock of the session. */
  async enrolled(entryId: string, bookingId: string): Promise<void> {
    requireTransaction();
    const { count } = await this.db.groupWaitlistEntry.updateMany({
      where: { id: entryId, status: GroupWaitlistStatus.WAITING },
      data: { status: GroupWaitlistStatus.ENROLLED, bookingId },
    });
    if (count === 0) throw this.closed();
  }

  /** 409 WAITLIST_ENTRY_CLOSED when the guest is not in line; under the lock of the session. */
  async assertWaiting(entryId: string): Promise<void> {
    const entry = await this.db.groupWaitlistEntry.findUnique({
      where: { id: entryId },
      select: { status: true },
    });
    if (entry?.status !== GroupWaitlistStatus.WAITING) throw this.closed();
  }

  /**
   * The guest leaves the line without a booking, and the next one may fit. Repeated it answers
   * with the entry as it is; 409 WAITLIST_ENTRY_CLOSED when the guest was booked meanwhile.
   */
  close(
    entry: GroupWaitlistEntry,
    { status, failReason }: WaitlistClose,
    actor: AuditActor,
  ): Promise<GroupWaitlistEntry> {
    return this.db.$transaction(async () => {
      await this.locks.lockSessions([entry.sessionId]);
      const current = await this.db.groupWaitlistEntry.findUniqueOrThrow({
        where: { id: entry.id },
      });
      if (current.status === GroupWaitlistStatus.ENROLLED) throw this.closed();
      if (current.status !== GroupWaitlistStatus.WAITING) return current;
      const closed = await this.db.groupWaitlistEntry.update({
        where: { id: entry.id },
        data: { status, failReason: failReason ?? null },
      });
      await this.events.waitlistChanged(closed, actor);
      return closed;
    });
  }

  /** Coming sessions somebody waits for: the hourly check of the events. */
  async sessionsWaiting(now: Date): Promise<string[]> {
    const rows = await this.db.groupSession.findMany({
      where: {
        status: GroupSessionStatus.SCHEDULED,
        startAt: { gt: now },
        waitlist: { some: { status: GroupWaitlistStatus.WAITING } },
      },
      select: { id: true },
      orderBy: { startAt: 'asc' },
    });
    return rows.map(({ id }) => id);
  }

  /** Guests who joined without the SMS code, for the limits of such requests. */
  countUnverified(
    by: { phone: string; waitingAt: Date } | { requestIp: string; since: Date },
  ): Promise<number> {
    return this.db.groupWaitlistEntry.count({
      where:
        'phone' in by
          ? {
              phone: by.phone,
              phoneUnverified: true,
              status: GroupWaitlistStatus.WAITING,
              // A cancelled session closes nothing: its line no longer waits for anything.
              session: {
                startAt: { gt: by.waitingAt },
                status: GroupSessionStatus.SCHEDULED,
              },
            }
          : {
              requestIp: by.requestIp,
              phoneUnverified: true,
              // One that became a booking is counted there.
              status: { not: GroupWaitlistStatus.ENROLLED },
              createdAt: { gt: by.since },
            },
    });
  }

  async clearIpsBefore(before: Date): Promise<number> {
    const { count } = await this.db.groupWaitlistEntry.updateMany({
      where: { requestIp: { not: null }, createdAt: { lt: before } },
      data: { requestIp: null },
    });
    return count;
  }

  private closed(): AppException {
    return new AppException(
      ErrorCode.WAITLIST_ENTRY_CLOSED,
      HttpStatus.CONFLICT,
    );
  }
}
