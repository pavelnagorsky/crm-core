import { Injectable } from '@nestjs/common';
import { LoyaltyAccount, Prisma } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';

/** Audit entries that change fields of the abonement rather than act on it. */
const MODIFY_EVENTS: readonly AuditEvent[] = [
  AuditEvent.ABONEMENT_CLIENT_CHANGED,
  AuditEvent.ABONEMENT_EXTENDED,
  AuditEvent.ABONEMENT_FROZEN,
];

/**
 * Publishes the events of an abonement in the transaction of its change (docs/loyalty-stage3-api.md,
 * section 12). Subject LOYALTY_ACCOUNT, the brand of the abonement; the audit entry only where
 * the table has one.
 */
@Injectable()
export class AbonementEventsService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async publish<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    data: TData,
    account: Pick<LoyaltyAccount, 'id' | 'brandId'>,
    actor: AuditActor,
    audit: { eventType: AuditEvent; payload: EntityAuditPayload } | null,
    options: { occurredAt?: Date; locationId?: string | null } = {},
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId: account.brandId,
      locationId: options.locationId ?? null,
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
      data,
      occurredAt: options.occurredAt ?? new Date(),
      audit: audit
        ? {
            entityType: AuditEntity.LOYALTY_ACCOUNT,
            entityId: account.id,
            eventType: audit.eventType,
            actionType: MODIFY_EVENTS.includes(audit.eventType)
              ? AuditActionType.MODIFY
              : AuditActionType.ACTION,
            payload: audit.payload,
          }
        : null,
    });
  }
}
