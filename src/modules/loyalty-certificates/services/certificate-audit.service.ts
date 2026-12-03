import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { LoyaltyAccount } from '@prisma/client';
import { AUDIT_EVENT } from '../../audit/constants/audit.constants.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditLogEvent } from '../../audit/interfaces/audit-log-event.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';

/** Audit entries of the operations on a certificate. Call after the commit of the operation. */
@Injectable()
export class CertificateAuditService {
  constructor(private readonly eventEmitter: EventEmitter2) {}

  record(
    eventType: AuditEvent,
    account: Pick<LoyaltyAccount, 'id' | 'brandId'>,
    actor: AuditActor,
    payload: EntityAuditPayload,
    occurredAt = new Date(),
  ): void {
    this.eventEmitter.emit(AUDIT_EVENT, {
      brandId: account.brandId,
      entityType: AuditEntity.LOYALTY_ACCOUNT,
      entityId: account.id,
      eventType,
      actionType:
        eventType === AuditEvent.CERTIFICATE_CLIENT_CHANGED ||
        eventType === AuditEvent.CERTIFICATE_EXTENDED
          ? AuditActionType.MODIFY
          : AuditActionType.ACTION,
      occurredAt,
      actor,
      payload,
    } satisfies AuditLogEvent);
  }
}
