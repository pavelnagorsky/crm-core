import { Injectable } from '@nestjs/common';
import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementSourceType,
  InventoryMovementType,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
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
import { InventoryDocumentItemCalculator } from '../calculators/inventory-document-item.calculator.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { documentInclude } from '../constants/inventory-document.include.js';
import { InventoryDocumentWithItems } from '../interfaces/inventory-document-with-items.interface.js';
import { InventoryReceiptLine } from '../interfaces/inventory-receipt-line.interface.js';
import { inventoryDocumentAudit } from '../utils/inventory-document-audit.js';

const RECEIPT_MAX_ITEMS = 500;
const ZERO = new Prisma.Decimal(0);

/** Posted receipts of products that have just been connected to the location and have no balance yet. */
@Injectable()
export class InventoryReceiptImportService {
  constructor(
    private readonly items: InventoryDocumentItemCalculator,
    private readonly valuation: InventoryValuationCalculator,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async post(
    locationId: string,
    lines: readonly InventoryReceiptLine[],
    note: string,
    actor: AuditActor,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<InventoryDocumentWithItems[]> {
    const received = lines.filter((line) => line.quantity !== null);
    const documents: InventoryDocumentWithItems[] = [];
    for (let start = 0; start < received.length; start += RECEIPT_MAX_ITEMS)
      documents.push(
        await this.postDocument(
          locationId,
          received.slice(start, start + RECEIPT_MAX_ITEMS),
          note,
          actor,
          now,
          tx,
        ),
      );
    return documents;
  }

  /** A receipt is created posted: its two journal entries, as for a document posted by hand. */
  private async publish(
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
      data: { documentId: document.id, type: document.type },
      audit: {
        entityType: AuditEntity.INVENTORY,
        entityId: document.id,
        eventType: AuditEvent.INVENTORY_DOCUMENT_CREATED,
        actionType: AuditActionType.CREATE,
        payload: {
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
        type: document.type,
        destinationLocationId: null,
      },
      audit: {
        entityType: AuditEntity.INVENTORY,
        entityId: document.id,
        eventType: AuditEvent.INVENTORY_DOCUMENT_POSTED,
        actionType: AuditActionType.ACTION,
        payload: {
          type: document.type,
          status: document.status,
          snapshot,
          sourceLocationId: document.locationId,
          destinationLocationId: null,
        } as Record<string, unknown> as AuditPayload,
      },
    });
  }

  private async postDocument(
    locationId: string,
    lines: readonly InventoryReceiptLine[],
    note: string,
    actor: AuditActor,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<InventoryDocumentWithItems> {
    const id = randomUUID();
    const items = lines.map((line, position) => {
      const values = this.items.normalize(
        InventoryDocumentType.RECEIPT,
        {
          productId: line.id,
          quantity: line.quantity ?? undefined,
          unitCost: line.unitCost ?? undefined,
        },
        line.unit,
      );
      const unitCost = values.unitCost ?? ZERO;
      const state = this.valuation.nextState(
        { quantity: ZERO, averageUnitCost: ZERO, stockValue: ZERO },
        values.quantity,
        unitCost,
        values.totalCost ?? undefined,
      );
      return { id: randomUUID(), line, position, values, unitCost, state };
    });
    await tx.inventoryDocument.create({
      data: {
        id,
        locationId,
        type: InventoryDocumentType.RECEIPT,
        status: InventoryDocumentStatus.POSTED,
        occurredAt: now,
        postedAt: now,
        note: note.slice(0, 1000),
        createdById: actor.id ?? null,
        createdByName: actor.name,
      },
    });
    await tx.inventoryDocumentItem.createMany({
      data: items.map(({ id: itemId, line, position, values }) => ({
        id: itemId,
        documentId: id,
        productLocationId: line.productLocationId,
        productId: line.id,
        productName: line.name,
        productSku: line.sku,
        productUnit: line.unit,
        position,
        ...values,
      })),
    });
    await tx.inventoryBalance.createMany({
      data: items.map(({ line, state }) => ({
        productLocationId: line.productLocationId,
        quantityOnHand: state.quantity,
        averageUnitCost: state.averageUnitCost,
        stockValue: state.stockValue,
      })),
    });
    await tx.inventoryMovement.createMany({
      data: items.map(({ id: itemId, line, unitCost, state }) => ({
        locationId,
        productLocationId: line.productLocationId,
        documentId: id,
        documentItemId: itemId,
        sourceType: InventoryMovementSourceType.INVENTORY_DOCUMENT,
        sourceId: id,
        sourceLocationId: locationId,
        type: InventoryMovementType.RECEIPT,
        productId: line.id,
        productName: line.name,
        productSku: line.sku,
        quantityDelta: state.quantity,
        quantityBefore: ZERO,
        quantityAfter: state.quantity,
        averageUnitCostBefore: ZERO,
        averageUnitCostAfter: state.averageUnitCost,
        stockValueBefore: ZERO,
        stockValueAfter: state.stockValue,
        unitCost,
        totalCost: state.totalCost,
        occurredAt: now,
        idempotencyKey: `${id}:post:${itemId}:${line.productLocationId}`,
      })),
    });
    const document = await tx.inventoryDocument.findUniqueOrThrow({
      where: { id },
      include: documentInclude,
    });
    await this.publish(tx, document, actor);
    return document;
  }
}
