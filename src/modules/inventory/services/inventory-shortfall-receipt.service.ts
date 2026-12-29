import { Injectable } from '@nestjs/common';
import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementType,
  BrandCounterKind,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { BrandCounterService } from '../../brand/counters/brand-counter.service.js';
import { documentInclude } from '../constants/inventory-document.include.js';
import { FOUND_ON_SALE_REASON } from '../constants/inventory-shortfall.constants.js';
import { InventoryShortfallReceiptLine } from '../interfaces/inventory-shortfall-receipt-line.interface.js';
import { InventoryDocumentMovementService } from './inventory-document-movement.service.js';
import { InventoryPostedDocumentPublisher } from './inventory-posted-document-publisher.service.js';
import { InventoryPurchaseCostService } from './inventory-purchase-cost.service.js';

/**
 * "Receive and sell": the quantity a sale lacks is received by a posted ADJUSTMENT in the
 * transaction of the sale, at the current average cost (the last purchase cost when the
 * stock is empty, else 0). The balances are locked by the caller and updated in place.
 */
@Injectable()
export class InventoryShortfallReceiptService {
  constructor(
    private readonly movements: InventoryDocumentMovementService,
    private readonly purchaseCosts: InventoryPurchaseCostService,
    private readonly documents: InventoryPostedDocumentPublisher,
    private readonly counters: BrandCounterService,
    private readonly db: DatabaseService,
  ) {}

  async receive(
    locationId: string,
    lines: readonly InventoryShortfallReceiptLine[],
    occurredAt: Date,
    actor: AuditActor,
  ): Promise<void> {
    requireTransaction();
    if (lines.length === 0) return;
    const lastCosts = await this.purchaseCosts.lastPurchaseUnitCosts(
      locationId,
      lines
        .filter((line) => line.balance.quantityOnHand.lte(0))
        .map((line) => line.balance.productLocationId),
    );
    const priced = lines.map((line) => {
      const unitCost = line.balance.quantityOnHand.gt(0)
        ? line.balance.averageUnitCost
        : (lastCosts.get(line.balance.productLocationId) ??
          new Prisma.Decimal(0));
      return { line, unitCost };
    });
    const now = actionNow();
    const number = await this.counters.nextForLocation(
      locationId,
      BrandCounterKind.INVENTORY_DOCUMENT,
    );
    const document = await this.db.inventoryDocument.create({
      data: {
        id: randomUUID(),
        locationId,
        number,
        type: InventoryDocumentType.ADJUSTMENT,
        status: InventoryDocumentStatus.POSTED,
        occurredAt,
        postedAt: now,
        createdAt: now,
        reason: FOUND_ON_SALE_REASON,
        createdById: actor.id ?? null,
        createdByName: actor.name,
        postedById: actor.id ?? null,
        postedByName: actor.name,
        items: {
          create: priced.map(({ line, unitCost }, position) => ({
            productLocationId: line.balance.productLocationId,
            productId: line.productId,
            productName: line.productName,
            productSku: line.productSku,
            productUnit: line.productUnit,
            quantity: line.quantity,
            unitCost,
            totalCost: MoneyUtils.quantize(line.quantity.mul(unitCost)),
            position,
          })),
        },
      },
      include: documentInclude,
    });
    for (const item of document.items) {
      const { line, unitCost } = priced[item.position];
      await this.movements.applyDocumentMovement(
        line.balance,
        item,
        document,
        item.quantity,
        unitCost,
        InventoryMovementType.ADJUSTMENT,
      );
    }
    await this.documents.publish(document, actor);
  }
}
