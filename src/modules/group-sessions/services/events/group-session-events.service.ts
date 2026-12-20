import { Injectable } from '@nestjs/common';
import { AuditEntity, GroupSession, Prisma } from '@prisma/client';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { DomainEventAudit } from '../../../domain-events/interfaces/domain-event-audit.interface.js';
import { DomainEventType } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import {
  GroupSeriesExtended,
  GroupSessionCreated,
} from '../../events/group-session.events.js';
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
