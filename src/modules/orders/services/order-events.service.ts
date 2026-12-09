import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { OrderEventData } from '../interfaces/order-event-data.interface.js';
import { OrderEventInput } from '../interfaces/order-event-input.interface.js';

/** Publishes an order fact, with its order history entry, in the transaction of the change. */
@Injectable()
export class OrderEvents {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async publish(
    tx: Prisma.TransactionClient,
    type: DomainEventType<OrderEventData>,
    input: OrderEventInput,
  ): Promise<void> {
    const { order, audit } = input;
    await this.publisher.publish(tx, type, {
      brandId: input.brandId ?? null,
      locationId: order.locationId,
      actor: input.actor,
      subject: { type: AuditEntity.ORDER, id: order.id },
      data: { orderId: order.id, clientId: order.clientId, ...input.data },
      audit: audit
        ? {
            entityType: AuditEntity.ORDER,
            entityId: order.id,
            eventType: audit.eventType,
            actionType: audit.actionType,
            payload: audit.payload as AuditPayload,
          }
        : null,
    });
  }
}
