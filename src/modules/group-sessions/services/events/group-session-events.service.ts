import { Injectable } from '@nestjs/common';
import {
  AuditEntity,
  GroupSeries,
  GroupSeriesMember,
  GroupSession,
  GroupWaitlistEntry,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { DomainEventAudit } from '../../../domain-events/interfaces/domain-event-audit.interface.js';
import { DomainEventType } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { GroupSeriesChangeKind } from '../../enums/group-series-change-kind.enum.js';
import { GroupSessionChangeKind } from '../../enums/group-session-change-kind.enum.js';
import {
  GroupSeriesChanged,
  GroupSeriesEnded,
  GroupSeriesEnrolled,
  GroupSeriesExtended,
  GroupSeriesLeft,
  GroupSessionCancelled,
  GroupSessionChanged,
  GroupSessionCreated,
  GroupSessionWaitlistChanged,
} from '../../events/group-session.events.js';
import { SeriesOperation } from '../../interfaces/series-operation.interface.js';
import { toGroupSeriesState } from '../../utils/group-series-state.js';
import { toGroupSessionState } from '../../utils/group-session-state.js';

/** Publishes the events of sessions and series, each in the transaction of its change. */
@Injectable()
export class GroupSessionEventsService {
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly db: DatabaseService,
  ) {}

  created(
    session: GroupSession,
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      session,
      actor,
      GroupSessionCreated,
      { sessionId: session.id, after: toGroupSessionState(session) },
      audit,
    );
  }

  changed(
    before: GroupSession,
    session: GroupSession,
    kinds: GroupSessionChangeKind[],
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      session,
      actor,
      GroupSessionChanged,
      {
        sessionId: session.id,
        before: toGroupSessionState(before),
        after: toGroupSessionState(session),
        changed: kinds,
      },
      audit,
    );
  }

  cancelled(
    session: GroupSession,
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      session,
      actor,
      GroupSessionCancelled,
      {
        sessionId: session.id,
        after: toGroupSessionState(session),
        reason: session.cancellationReason,
      },
      audit,
    );
  }

  async waitlistChanged(
    entry: GroupWaitlistEntry,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(GroupSessionWaitlistChanged, {
      locationId: entry.locationId,
      actor,
      subject: { type: AuditEntity.GROUP_SESSION, id: entry.sessionId },
      data: {
        sessionId: entry.sessionId,
        entryId: entry.id,
        status: entry.status,
      },
    });
  }

  async seriesChanged(
    series: GroupSeries,
    operation: SeriesOperation,
    changed: GroupSeriesChangeKind[],
    actor: AuditActor,
    audit: DomainEventAudit,
  ): Promise<void> {
    await this.publisher.publish(GroupSeriesChanged, {
      locationId: series.locationId,
      actor,
      subject: { type: 'GROUP_SERIES', id: series.id },
      data: {
        ...operation,
        seriesId: series.id,
        changed,
        after: toGroupSeriesState(series),
      },
      audit,
    });
  }

  async seriesEnded(
    series: GroupSeries,
    operation: SeriesOperation,
    reason: string | null,
    actor: AuditActor,
    audit: DomainEventAudit,
  ): Promise<void> {
    await this.publisher.publish(GroupSeriesEnded, {
      locationId: series.locationId,
      actor,
      subject: { type: 'GROUP_SERIES', id: series.id },
      data: {
        ...operation,
        seriesId: series.id,
        after: toGroupSeriesState(series),
        reason,
      },
      audit,
    });
  }

  async seriesExtended(
    locationId: string,
    seriesId: string,
    sessionIds: string[],
  ): Promise<void> {
    await this.publisher.publish(GroupSeriesExtended, {
      locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: 'GROUP_SERIES', id: seriesId },
      data: { seriesId, sessionIds },
    });
  }

  async memberEnrolled(
    locationId: string,
    member: GroupSeriesMember,
    fromStartAt: Date,
    notifyClient: boolean,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(GroupSeriesEnrolled, {
      locationId,
      actor,
      subject: { type: 'GROUP_SERIES', id: member.seriesId },
      data: {
        seriesId: member.seriesId,
        memberId: member.id,
        clientId: member.clientId,
        partySize: member.partySize,
        fromStartAt: fromStartAt.toISOString(),
        notifyClient,
      },
    });
  }

  async memberLeft(
    locationId: string,
    member: GroupSeriesMember,
    fromStartAt: Date,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(GroupSeriesLeft, {
      locationId,
      actor,
      subject: { type: 'GROUP_SERIES', id: member.seriesId },
      data: {
        seriesId: member.seriesId,
        memberId: member.id,
        clientId: member.clientId,
        fromStartAt: fromStartAt.toISOString(),
      },
    });
  }

  /** The one place that raises the version of a session. */
  private async publish<TData>(
    session: GroupSession,
    actor: AuditActor,
    type: DomainEventType<TData>,
    data: TData,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    requireTransaction();
    const { version } = await this.db.groupSession.update({
      where: { id: session.id },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    await this.publisher.publish(type, {
      locationId: session.locationId,
      actor,
      subject: { type: AuditEntity.GROUP_SESSION, id: session.id, version },
      data,
      audit,
    });
  }
}
