import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { OrderEventData } from '../interfaces/order-event-data.interface.js';

/** Publishes an order fact with its order history entry in the transaction of the change. */
@Injectable()
export class OrderAuditService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async record(
    tx: Prisma.TransactionClient,
    type: DomainEventType<OrderEventData>,
    /** Null: the publisher takes the brand of the location. */
    brandId: string | null,
    locationId: string,
    orderId: string,
    eventType: AuditEvent,
    actionType: AuditActionType,
    actor: AuditActor,
    payload: Record<string, unknown>,
    data: Omit<OrderEventData, 'orderId'> = {},
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.ORDER, id: orderId },
      data: { orderId, ...data },
      audit: {
        entityType: AuditEntity.ORDER,
        entityId: orderId,
        eventType,
        actionType,
        payload,
      },
    });
  }

  /** An order fact without a history entry of its own (the entry of the same action has it). */
  async publish(
    tx: Prisma.TransactionClient,
    type: DomainEventType<OrderEventData>,
    brandId: string | null,
    locationId: string,
    orderId: string,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      brandId,
      locationId,
      actor,
      subject: { type: AuditEntity.ORDER, id: orderId },
      data: { orderId },
    });
  }
}
