import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  InventoryDocumentCreated,
  InventoryDocumentPosted,
} from '../events/inventory.events.js';
import { InventoryDocumentWithItems } from '../interfaces/inventory-document-with-items.interface.js';
import { inventoryDocumentAudit } from '../utils/inventory-document-audit.js';

/**
 * A document created posted (receipt import, stock found on sale): its two journal entries,
 * as for a document posted by hand.
 */
@Injectable()
export class InventoryPostedDocumentPublisher {
  constructor(private readonly publisher: DomainEventPublisher) {}

  async publish(
    tx: Prisma.TransactionClient,
    document: InventoryDocumentWithItems,
    actor: AuditActor,
  ): Promise<void> {
    const subject = { type: AuditEntity.INVENTORY, id: document.id };
    const snapshot = inventoryDocumentAudit(document);
    await this.publisher.publish(tx, InventoryDocumentCreated, {
      locationId: document.locationId,
      actor,
      subject,
      data: {
        documentId: document.id,
        number: document.number,
        type: document.type,
      },
      audit: {
        entityType: AuditEntity.INVENTORY,
        entityId: document.id,
        eventType: AuditEvent.INVENTORY_DOCUMENT_CREATED,
        actionType: AuditActionType.CREATE,
        payload: {
          number: document.number,
          type: document.type,
          itemCount: document.items.length,
          snapshot,
        } as Record<string, unknown> as AuditPayload,
      },
    });
    await this.publisher.publish(tx, InventoryDocumentPosted, {
      locationId: document.locationId,
      actor,
      subject,
      data: {
        documentId: document.id,
        number: document.number,
        type: document.type,
        destinationLocationId: null,
      },
      audit: {
        entityType: AuditEntity.INVENTORY,
        entityId: document.id,
        eventType: AuditEvent.INVENTORY_DOCUMENT_POSTED,
        actionType: AuditActionType.ACTION,
        payload: {
          number: document.number,
          type: document.type,
          status: document.status,
          snapshot,
          sourceLocationId: document.locationId,
          destinationLocationId: null,
        } as Record<string, unknown> as AuditPayload,
      },
    });
  }
}
