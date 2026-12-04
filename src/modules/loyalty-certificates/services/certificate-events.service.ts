import { Injectable } from '@nestjs/common';
import { LoyaltyAccount, Prisma } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';

/** Publishes the event of an operation on a certificate with its journal entry, in the operation's transaction. */
@Injectable()
export class CertificateEventsService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async publish<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    data: TData,
    eventType: AuditEvent,
    account: Pick<LoyaltyAccount, 'id' | 'brandId'>,
    actor: AuditActor,
    payload: EntityAuditPayload,
    occurredAt = new Date(),
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId: account.brandId,
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
      data,
      occurredAt,
      audit: {
        entityType: AuditEntity.LOYALTY_ACCOUNT,
        entityId: account.id,
        eventType,
        actionType:
          eventType === AuditEvent.CERTIFICATE_CLIENT_CHANGED ||
          eventType === AuditEvent.CERTIFICATE_EXTENDED
            ? AuditActionType.MODIFY
            : AuditActionType.ACTION,
        payload,
      },
    });
  }
}
