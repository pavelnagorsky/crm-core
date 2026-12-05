import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { productAuditChanges } from '../utils/product-audit-changes.js';

@Injectable()
export class ProductAuditService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  /** Publishes the event with a MODIFY audit entry of the changed fields; nothing changed, nothing published. */
  async publishChanges<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    brandId: string,
    locationId: string | null,
    entityId: string,
    eventType: AuditEvent,
    actor: AuditActor,
    oldValue: Record<string, unknown>,
    newValue: Record<string, unknown>,
    fields: string[],
  ): Promise<void> {
    const changes = productAuditChanges(oldValue, newValue, fields);
    if (changes.length === 0) return;
    await this.publishAudit(
      tx,
      event,
      data,
      brandId,
      locationId,
      entityId,
      eventType,
      AuditActionType.MODIFY,
      actor,
      { changes },
    );
  }

  async publishAudit<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    brandId: string,
    locationId: string | null,
    entityId: string,
    eventType: AuditEvent,
    actionType: AuditActionType,
    actor: AuditActor,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.publisher.publish(tx, event, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.PRODUCT, id: entityId },
      data,
      audit: {
        entityType: AuditEntity.PRODUCT,
        entityId,
        eventType,
        actionType,
        payload,
      },
    });
  }
}
