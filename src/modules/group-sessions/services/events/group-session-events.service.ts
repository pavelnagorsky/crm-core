import { Injectable } from '@nestjs/common';
import {
  AuditEntity,
  GroupSeries,
  GroupSeriesMember,
  GroupSession,
  GroupWaitlistEntry,
  Prisma,
} from '@prisma/client';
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

type Tx = Prisma.TransactionClient;

/** Publishes the events of sessions and series, each in the transaction of its change. */
@Injectable()
export class GroupSessionEventsService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  created(
    tx: Tx,
    session: GroupSession,
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      tx,
      session,
      actor,
      GroupSessionCreated,
      { sessionId: session.id, after: toGroupSessionState(session) },
      audit,
    );
  }

  changed(
    tx: Tx,
    before: GroupSession,
    session: GroupSession,
    kinds: GroupSessionChangeKind[],
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      tx,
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
    tx: Tx,
    session: GroupSession,
    actor: AuditActor,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    return this.publish(
      tx,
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
    tx: Tx,
    entry: GroupWaitlistEntry,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSessionWaitlistChanged, {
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
    tx: Tx,
    series: GroupSeries,
    operation: SeriesOperation,
    changed: GroupSeriesChangeKind[],
    actor: AuditActor,
    audit: DomainEventAudit,
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSeriesChanged, {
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
    tx: Tx,
    series: GroupSeries,
    operation: SeriesOperation,
    reason: string | null,
    actor: AuditActor,
    audit: DomainEventAudit,
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSeriesEnded, {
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
    tx: Tx,
    locationId: string,
    seriesId: string,
    sessionIds: string[],
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSeriesExtended, {
      locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: 'GROUP_SERIES', id: seriesId },
      data: { seriesId, sessionIds },
    });
  }

  async memberEnrolled(
    tx: Tx,
    locationId: string,
    member: GroupSeriesMember,
    fromStartAt: Date,
    notifyClient: boolean,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSeriesEnrolled, {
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
    tx: Tx,
    locationId: string,
    member: GroupSeriesMember,
    fromStartAt: Date,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, GroupSeriesLeft, {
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
    tx: Tx,
    session: GroupSession,
    actor: AuditActor,
    type: DomainEventType<TData>,
    data: TData,
    audit: DomainEventAudit | null,
  ): Promise<void> {
    const { version } = await tx.groupSession.update({
      where: { id: session.id },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    await this.publisher.publish(tx, type, {
      locationId: session.locationId,
      actor,
      subject: { type: AuditEntity.GROUP_SESSION, id: session.id, version },
      data,
      audit,
    });
  }
}
