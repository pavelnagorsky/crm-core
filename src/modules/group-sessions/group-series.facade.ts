import { HttpStatus, Injectable } from '@nestjs/common';
import {
  GroupSeries,
  GroupSeriesMember,
  GroupSeriesMemberStatus,
  GroupSeriesStatus,
  GroupSession,
  GroupSessionStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { SeriesForNotice } from './interfaces/series-for-notice.interface.js';
import { SeriesMemberInput } from './interfaces/series-member-input.interface.js';
import { SessionStartRange } from './interfaces/session-start-range.interface.js';
import { GroupSessionEventsService } from './services/events/group-session-events.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Permanent members of a series, for bookings (docs/companies-groups-tech.md, 6.3). Every write
 * takes step 3a of the lock order (CLAUDE.md): the series, the sessions, then the member row.
 */
@Injectable()
export class GroupSeriesFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: GroupSessionEventsService,
  ) {}

  findSeries(seriesId: string): Promise<GroupSeries | null> {
    return this.db.groupSeries.findUnique({ where: { id: seriesId } });
  }

  /** The series with its service and staff names; null for an unknown one or one of a deleted location. */
  async findForNotice(
    seriesId: string,
    tx: Tx = this.db,
  ): Promise<SeriesForNotice | null> {
    const row = await tx.groupSeries.findFirst({
      where: { id: seriesId, location: ACTIVE_LOCATION_WHERE },
      select: {
        locationId: true,
        weekdays: true,
        startMinute: true,
        endsOn: true,
        service: { select: { title: true } },
        staff: { select: { name: true } },
      },
    });
    if (!row) return null;
    const { service, staff, ...series } = row;
    return { ...series, serviceTitle: service.title, staffName: staff.name };
  }

  /**
   * Ids of the sessions of a series that start in `startAt`, any status. Pass `tx` inside a
   * transaction that holds locks.
   */
  async sessionIds(
    seriesId: string,
    startAt: SessionStartRange,
    tx: Tx = this.db,
  ): Promise<string[]> {
    const rows = await tx.groupSession.findMany({
      where: { seriesId, startAt },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * The client becomes a member, or stays the one they are. The series is locked, so sessions the
   * generator adds meanwhile are either seen after this transaction or enrolled by their event.
   * 409 GROUP_SERIES_ENDED; GROUP_SERIES_MEMBER_EXISTS for a member with another party size.
   */
  async join(tx: Tx, input: SeriesMemberInput): Promise<GroupSeriesMember> {
    const { seriesId, clientId, partySize } = input;
    await tx.$queryRaw`SELECT "id" FROM "GroupSeries" WHERE "id" = ${seriesId} FOR UPDATE`;
    const series = await tx.groupSeries.findUniqueOrThrow({
      where: { id: seriesId },
    });
    if (series.status !== GroupSeriesStatus.ACTIVE)
      throw new AppException(ErrorCode.GROUP_SERIES_ENDED, HttpStatus.CONFLICT);
    const fromDate = TimeUtils.dateOnly(input.fromDate);
    const member = await tx.groupSeriesMember.findFirst({
      where: { seriesId, clientId, status: GroupSeriesMemberStatus.ACTIVE },
    });
    if (!member)
      return tx.groupSeriesMember.create({
        data: {
          seriesId,
          clientId,
          partySize,
          fromDate,
          createdByUserId: input.createdByUserId,
        },
      });
    if (member.partySize !== partySize)
      throw new AppException(
        ErrorCode.GROUP_SERIES_MEMBER_EXISTS,
        HttpStatus.CONFLICT,
        { partySize: member.partySize },
      );
    if (member.fromDate <= fromDate) return member;
    return tx.groupSeriesMember.update({
      where: { id: member.id },
      data: { fromDate },
    });
  }

  /** The bookings of a new member are made. */
  async publishEnrolled(
    locationId: string,
    member: GroupSeriesMember,
    fromStartAt: Date,
    notifyClient: boolean,
    actor: AuditActor,
  ): Promise<void> {
    await this.db.$transaction((tx) =>
      this.events.memberEnrolled(
        tx,
        locationId,
        member,
        fromStartAt,
        notifyClient,
        actor,
      ),
    );
  }

  /**
   * Takes the client off the group; nothing for one who has left already, so a broken off leave
   * can go on. 409 GROUP_SERIES_MEMBER_LEFT for a client who was never in it.
   */
  async leave(
    locationId: string,
    seriesId: string,
    clientId: string,
    fromStartAt: Date,
    actor: AuditActor,
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "GroupSeriesMember" WHERE "seriesId" = ${seriesId} AND "clientId" = ${clientId} ORDER BY "id" FOR UPDATE`;
      const members = await tx.groupSeriesMember.findMany({
        where: { seriesId, clientId },
      });
      if (members.length === 0)
        throw new AppException(
          ErrorCode.GROUP_SERIES_MEMBER_LEFT,
          HttpStatus.CONFLICT,
        );
      const active = members.find(
        (member) => member.status === GroupSeriesMemberStatus.ACTIVE,
      );
      if (!active) return;
      await tx.groupSeriesMember.update({
        where: { id: active.id },
        data: { status: GroupSeriesMemberStatus.LEFT, leftAt: new Date() },
      });
      await this.events.memberLeft(tx, locationId, active, fromStartAt, actor);
    });
  }

  /**
   * Holds the membership while a booking is made by it: 409 GROUP_SERIES_MEMBER_LEFT when the
   * client was taken off meanwhile, so leaving never misses a booking.
   */
  async holdMember(tx: Tx, memberId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ status: GroupSeriesMemberStatus }[]>`
      SELECT "status" FROM "GroupSeriesMember" WHERE "id" = ${memberId} FOR SHARE`;
    if (rows[0]?.status !== GroupSeriesMemberStatus.ACTIVE)
      throw new AppException(
        ErrorCode.GROUP_SERIES_MEMBER_LEFT,
        HttpStatus.CONFLICT,
      );
  }

  activeMembers(seriesId: string): Promise<GroupSeriesMember[]> {
    return this.db.groupSeriesMember.findMany({
      where: { seriesId, status: GroupSeriesMemberStatus.ACTIVE },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** This session and the later ones of its series that have not started. */
  sessionsFrom(session: GroupSession, now: Date): Promise<GroupSession[]> {
    return this.db.groupSession.findMany({
      where: {
        seriesId: session.seriesId,
        status: GroupSessionStatus.SCHEDULED,
        startAt: { gte: session.startAt },
        OR: [{ id: session.id }, { startAt: { gt: now } }],
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Coming sessions that wait for the permanent members, all or of these ids. */
  closedSessions(
    now: Date,
    sessionIds?: readonly string[],
  ): Promise<GroupSession[]> {
    return this.db.groupSession.findMany({
      where: {
        ...(sessionIds && { id: { in: [...sessionIds] } }),
        status: GroupSessionStatus.SCHEDULED,
        seriesId: { not: null },
        openedAt: null,
        startAt: { gt: now },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** The permanent members are in: the session is open for online booking. */
  async open(sessionIds: readonly string[], now: Date): Promise<void> {
    await this.db.groupSession.updateMany({
      where: { id: { in: [...sessionIds] }, openedAt: null },
      data: { openedAt: now },
    });
  }
}
