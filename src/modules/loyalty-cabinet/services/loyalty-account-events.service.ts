import { Injectable } from '@nestjs/common';
import { LoyaltyAccount, Prisma } from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { AccountPublication } from '../interfaces/account-publication.interface.js';

/** Audit entries that change fields of the account rather than act on it. */
const MODIFY_EVENTS: readonly AuditEvent[] = [
  AuditEvent.CERTIFICATE_CLIENT_CHANGED,
  AuditEvent.CERTIFICATE_EXTENDED,
  AuditEvent.ABONEMENT_CLIENT_CHANGED,
  AuditEvent.ABONEMENT_EXTENDED,
  AuditEvent.ABONEMENT_FROZEN,
];

/**
 * Publishes the event of a certificate or an abonement in the transaction of its change, with its
 * audit entry (docs/loyalty-stage1-api.md, docs/loyalty-stage3-api.md, section 12). Subject
 * LOYALTY_ACCOUNT, the brand of the account.
 */
@Injectable()
export class LoyaltyAccountEventsService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async publish(
    tx: Prisma.TransactionClient,
    account: Pick<LoyaltyAccount, 'id' | 'brandId'>,
    actor: AuditActor,
    publication: AccountPublication,
    options: { occurredAt?: Date; locationId?: string | null } = {},
  ): Promise<void> {
    const { audit } = publication;
    await this.publisher.publish(tx, publication.type, {
      brandId: account.brandId,
      locationId: options.locationId ?? null,
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
      data: publication.data,
      occurredAt: options.occurredAt ?? actionNow(),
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
