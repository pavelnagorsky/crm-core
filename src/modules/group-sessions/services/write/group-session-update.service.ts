import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSeriesMemberStatus, GroupSession } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { BookingOccupancyService } from '../../../bookings/services/read/booking-occupancy.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { GroupSeriesChangeKind } from '../../enums/group-series-change-kind.enum.js';
import { GroupSessionChangeKind } from '../../enums/group-session-change-kind.enum.js';
import { ChangedGroupSessions } from '../../interfaces/changed-group-sessions.interface.js';
import { SessionChange } from '../../interfaces/session-change.interface.js';
import { SessionEditPlan } from '../../interfaces/session-edit-plan.interface.js';
import { SessionScopeRows } from '../../interfaces/session-scope-rows.interface.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';
import { GroupSeriesGenerator } from './group-series-generator.service.js';
import { GroupSessionAudit } from './group-session-audit.service.js';
import { GroupSessionCanceller } from './group-session-canceller.service.js';
import { GroupSessionChecks } from './group-session-checks.service.js';
import { GroupSessionEditPlanner } from './group-session-edit-planner.service.js';
import { GroupSessionLocks } from './group-session-locks.service.js';
import { GroupSessionStore } from './group-session-store.service.js';

/**
 * An edit of a session or of it and the later ones (tech plan, 6.1). Bookings of the participants
 * are never touched here: bookings react to the events.
 */
@Injectable()
export class GroupSessionUpdateService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly locks: GroupSessionLocks,
    private readonly planner: GroupSessionEditPlanner,
    private readonly checks: GroupSessionChecks,
    private readonly store: GroupSessionStore,
    private readonly canceller: GroupSessionCanceller,
    private readonly occupancy: BookingOccupancyService,
    private readonly generator: GroupSeriesGenerator,
    private readonly events: GroupSessionEventsService,
    private readonly audits: GroupSessionAudit,
  ) {}

  async update(
    locationId: string,
    sessionId: string,
    change: SessionChange,
    expectedVersion: number,
    actor: AuditActor,
    now = new Date(),
  ): Promise<ChangedGroupSessions> {
    const { timezone } = await this.locations.getLocale(locationId);
    const { seriesId, ...result } = await this.db.$transaction(
      async () => {
        await this.locations.lockActive(locationId);
        const rows = await this.locks.lockScope(
          locationId,
          sessionId,
          change.scope,
          expectedVersion,
          now,
        );
        const plan = await this.planner.plan(rows, change, timezone, now);
        await this.assertPossible(rows, plan, change, timezone);
        return this.write(rows, plan, actor, timezone, now);
      },
      { retryLabel: 'group-session-update', timeout: 30_000 },
    );
    // A later last day: its sessions appear at once, not at night.
    const extended = seriesId
      ? await this.generator.extend(locationId, seriesId, now)
      : 0;
    return { ...result, created: result.created + extended };
  }

  private async assertPossible(
    { session, sessions }: SessionScopeRows,
    plan: SessionEditPlan,
    change: SessionChange,
    timezone: string,
  ): Promise<void> {
    const { locationId } = session;
    if (change.staffId !== undefined)
      await this.checks.assertPerforms(
        locationId,
        session.serviceId,
        change.staffId,
      );
    await this.checks.holdStaffTime(
      locationId,
      [
        ...plan.changed
          .filter(({ kinds }) => movesStaffTime(kinds))
          .map(({ next }) => next),
        ...plan.added,
      ],
      timezone,
      sessions.map((item) => item.id),
    );
    await this.assertSeats(plan);
  }

  /** Fewer seats than people in them: 409 GROUP_SESSION_SEATS_BELOW_TAKEN with the most taken. */
  private async assertSeats(plan: SessionEditPlan): Promise<void> {
    const fewer = plan.changed.filter(
      ({ session, next }) => next.seats < session.seats,
    );
    const taken = await this.occupancy.sessionSeats(
      fewer.map(({ session }) => session.id),
    );
    const over = fewer
      .map(({ session, next }) => ({
        startAt: session.startAt,
        seats: next.seats,
        taken: taken.get(session.id)?.seats ?? 0,
      }))
      .filter((item) => item.taken > item.seats)
      .sort((a, b) => b.taken - a.taken);
    if (over.length > 0)
      throw new AppException(
        ErrorCode.GROUP_SESSION_SEATS_BELOW_TAKEN,
        HttpStatus.CONFLICT,
        { taken: over[0].taken, startAt: over[0].startAt.toISOString() },
      );
  }

  private async write(
    rows: SessionScopeRows,
    plan: SessionEditPlan,
    actor: AuditActor,
    timezone: string,
    now: Date,
  ): Promise<ChangedGroupSessions & { seriesId: string | null }> {
    requireTransaction();
    const { session, series } = rows;
    const result = {
      updated: plan.changed.length,
      cancelled: plan.dropped.length,
      created: 0,
      seriesId: null,
    };
    if (plan.changed.length === 0 && !plan.series && !plan.dropped.length)
      return result;
    const audit = await this.audits.updated(rows, plan, timezone);
    for (const { session: before, next, kinds } of plan.changed) {
      const after = await this.db.groupSession.update({
        where: { id: before.id },
        data: { ...next, changedWithSeries: series !== null },
      });
      await this.events.changed(
        before,
        after,
        kinds,
        actor,
        series ? null : audit,
      );
    }
    if (!series) return result;

    const clientIds = await this.occupancy.sessionClientIds([
      ...plan.changed
        .filter(({ kinds }) => movesStaffTime(kinds))
        .map((item) => item.session.id),
      ...plan.dropped.map((item) => item.id),
    ]);
    await this.canceller.cancel(plan.dropped, {
      actor,
      reason: null,
      withSeries: true,
      freeDay: true,
      audit: null,
      now,
    });
    const created = await this.addSessions(
      session,
      series.id,
      plan,
      actor,
      now,
    );
    // Members get the new days too (GroupSeriesFillService books them silently): they hear of it here.
    if (created > 0) {
      const members = await this.db.groupSeriesMember.findMany({
        where: { seriesId: series.id, status: GroupSeriesMemberStatus.ACTIVE },
        select: { clientId: true },
      });
      for (const { clientId } of members)
        if (!clientIds.includes(clientId)) clientIds.push(clientId);
    }
    const after = await this.db.groupSeries.update({
      where: { id: series.id },
      data: { ...plan.series?.data, version: { increment: 1 } },
    });
    await this.events.seriesChanged(
      after,
      {
        operationId: randomUUID(),
        fromStartAt: session.startAt.toISOString(),
        clientIds,
      },
      plan.series?.kinds ?? sessionKinds(plan),
      actor,
      audit,
    );
    return { ...result, created, seriesId: series.id };
  }

  /** Sessions on new weekdays, closed for online booking until the permanent members are in. */
  private async addSessions(
    session: GroupSession,
    seriesId: string,
    plan: SessionEditPlan,
    actor: AuditActor,
    now: Date,
  ): Promise<number> {
    if (plan.added.length === 0) return 0;
    const members = await this.db.groupSeriesMember.count({
      where: { seriesId, status: GroupSeriesMemberStatus.ACTIVE },
    });
    const added = await this.store.insert(
      {
        locationId: session.locationId,
        serviceId: session.serviceId,
        seriesId,
        createdByUserId: actor.id ?? null,
        openedAt: members > 0 ? null : now,
      },
      plan.added,
    );
    for (const item of added) await this.events.created(item, actor, null);
    if (added.length > 0)
      await this.events.seriesExtended(
        session.locationId,
        seriesId,
        added.map((item) => item.id),
      );
    return added.length;
  }
}

function movesStaffTime(kinds: readonly GroupSessionChangeKind[]): boolean {
  return kinds.some((kind) => kind !== GroupSessionChangeKind.SEATS);
}

/** Sessions edited one by one before are brought back to the rule: the rule itself stays. */
function sessionKinds(plan: SessionEditPlan): GroupSeriesChangeKind[] {
  return [...new Set(plan.changed.flatMap(({ kinds }) => kinds))].map(
    (kind) => GroupSeriesChangeKind[kind],
  );
}
