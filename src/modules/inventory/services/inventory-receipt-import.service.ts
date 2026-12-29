import { Injectable } from '@nestjs/common';
import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementSourceType,
  InventoryMovementType,
  BrandCounterKind,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { InventoryDocumentItemCalculator } from '../calculators/inventory-document-item.calculator.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { documentInclude } from '../constants/inventory-document.include.js';
import { InventoryDocumentWithItems } from '../interfaces/inventory-document-with-items.interface.js';
import { InventoryReceiptLine } from '../interfaces/inventory-receipt-line.interface.js';
import { InventoryPostedDocumentPublisher } from './inventory-posted-document-publisher.service.js';

const RECEIPT_MAX_ITEMS = 500;
const ZERO = new Prisma.Decimal(0);

/** Posted receipts of products that have just been connected to the location and have no balance yet. */
@Injectable()
export class InventoryReceiptImportService {
  constructor(
    private readonly items: InventoryDocumentItemCalculator,
    private readonly valuation: InventoryValuationCalculator,
    private readonly documents: InventoryPostedDocumentPublisher,
    private readonly counters: BrandCounterService,
    private readonly db: DatabaseService,
  ) {}

  async post(
    locationId: string,
    lines: readonly InventoryReceiptLine[],
    note: string,
    actor: AuditActor,
    now: Date,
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
        ),
      );
    return documents;
  }

  private async postDocument(
    locationId: string,
    lines: readonly InventoryReceiptLine[],
    note: string,
    actor: AuditActor,
    now: Date,
  ): Promise<InventoryDocumentWithItems> {
    requireTransaction();
    const number = await this.counters.nextForLocation(
      locationId,
      BrandCounterKind.INVENTORY_DOCUMENT,
    );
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
    await this.db.inventoryDocument.create({
      data: {
        id,
        locationId,
        number,
        type: InventoryDocumentType.RECEIPT,
        status: InventoryDocumentStatus.POSTED,
        occurredAt: now,
        postedAt: now,
        note: note.slice(0, 1000),
        createdById: actor.id ?? null,
        createdByName: actor.name,
        postedById: actor.id ?? null,
        postedByName: actor.name,
      },
    });
    await this.db.inventoryDocumentItem.createMany({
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
    await this.db.inventoryBalance.createMany({
      data: items.map(({ line, state }) => ({
        productLocationId: line.productLocationId,
        quantityOnHand: state.quantity,
        averageUnitCost: state.averageUnitCost,
        stockValue: state.stockValue,
      })),
    });
    await this.db.inventoryMovement.createMany({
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
    const document = await this.db.inventoryDocument.findUniqueOrThrow({
      where: { id },
      include: documentInclude,
    });
    await this.documents.publish(document, actor);
    return document;
  }
}
