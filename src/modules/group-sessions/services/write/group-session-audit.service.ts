import { Injectable } from '@nestjs/common';
import { AuditEntity, AuditEvent, GroupSession, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditFieldChange } from '../../../audit/interfaces/audit-field-change.interface.js';
import { DomainEventAudit } from '../../../domain-events/interfaces/domain-event-audit.interface.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { SessionEditPlan } from '../../interfaces/session-edit-plan.interface.js';
import { SessionScopeRows } from '../../interfaces/session-scope-rows.interface.js';
import { toGroupSeriesState } from '../../utils/group-series-state.js';

type Tx = Prisma.TransactionClient;

/** Journal entries of an edit and a cancellation: one per action, on the session it started from. */
@Injectable()
export class GroupSessionAudit {
  constructor(private readonly staff: StaffService) {}

  async updated(
    tx: Tx,
    { session, series }: SessionScopeRows,
    plan: SessionEditPlan,
    timezone: string,
  ): Promise<DomainEventAudit> {
    return this.entry(
      tx,
      session,
      AuditEvent.GROUP_SESSION_UPDATED,
      AuditActionType.MODIFY,
      {
        following: series !== null,
        changes: [
          ...(await this.sessionChanges(tx, session, plan, timezone)),
          ...ruleChanges(series, plan),
        ],
      },
    );
  }

  cancelled(
    tx: Tx,
    session: GroupSession,
    following: boolean,
    reason: string | null,
  ): Promise<DomainEventAudit> {
    return this.entry(
      tx,
      session,
      AuditEvent.GROUP_SESSION_CANCELLED,
      AuditActionType.MODIFY,
      { following, reason },
    );
  }

  /** What changed in the session itself, or in the first one that does. */
  private async sessionChanges(
    tx: Tx,
    session: GroupSession,
    plan: SessionEditPlan,
    timezone: string,
  ): Promise<AuditFieldChange[]> {
    const first =
      plan.changed.find((item) => item.session.id === session.id) ??
      plan.changed[0];
    if (!first) return [];
    const { session: before, next } = first;
    const names = await this.staff.namesByIds(
      [before.staffId, next.staffId],
      tx,
    );
    const time = (item: { startAt: Date; endAt: Date }) =>
      [item.startAt, item.endAt]
        .map((instant) =>
          TimeUtils.minutesToHHmm(TimeUtils.dateToMinutes(instant, timezone)),
        )
        .join('-');
    return [
      { field: 'time', from: time(before), to: time(next) },
      {
        field: 'staffName',
        from: names.get(before.staffId) ?? '',
        to: names.get(next.staffId) ?? '',
      },
      { field: 'seats', from: `${before.seats}`, to: `${next.seats}` },
    ].filter(({ from, to }) => from !== to);
  }

  private async entry(
    tx: Tx,
    session: GroupSession,
    eventType: AuditEvent,
    actionType: AuditActionType,
    details: object,
  ): Promise<DomainEventAudit> {
    const service = await tx.service.findUniqueOrThrow({
      where: { id: session.serviceId },
      select: { title: true },
    });
    return {
      entityType: AuditEntity.GROUP_SESSION,
      entityId: session.id,
      eventType,
      actionType,
      payload: {
        serviceTitle: service.title,
        startAt: session.startAt.toISOString(),
        endAt: session.endAt.toISOString(),
        ...details,
      },
    };
  }
}

function ruleChanges(
  series: SessionScopeRows['series'],
  plan: SessionEditPlan,
): AuditFieldChange[] {
  if (!series || !plan.series) return [];
  const { weekdays, endsOn } = plan.series.data;
  const before = toGroupSeriesState(series);
  return [
    ...(Array.isArray(weekdays)
      ? [
          {
            field: 'weekdays',
            from: before.weekdays.join(','),
            to: weekdays.join(','),
          },
        ]
      : []),
    ...(endsOn !== undefined
      ? [
          {
            field: 'endsOn',
            from: before.endsOn ?? '',
            to: endsOn instanceof Date ? TimeUtils.dateOnlyStr(endsOn) : '',
          },
        ]
      : []),
  ];
}
