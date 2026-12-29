import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventoryMovementSourceType,
  InventoryMovementType,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { InventorySaleCost } from '../interfaces/inventory-sale-cost.interface.js';
import { InventorySaleLine } from '../interfaces/inventory-sale-line.interface.js';
import { InventorySaleOptions } from '../interfaces/inventory-sale-options.interface.js';
import { StockShortfallLine } from '../interfaces/stock-shortfall-line.interface.js';
import { saleShortfalls } from '../rules/stock-shortfall.rules.js';
import { InventoryBalanceLockService } from './inventory-balance-lock.service.js';
import { InventoryLowStockService } from './inventory-low-stock.service.js';
import { InventoryShortfallReceiptService } from './inventory-shortfall-receipt.service.js';

@Injectable()
export class InventorySalesService {
  constructor(
    private readonly compute: InventoryValuationCalculator,
    private readonly balanceLocks: InventoryBalanceLockService,
    private readonly lowStock: InventoryLowStockService,
    private readonly shortfalls: InventoryShortfallReceiptService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * Writes off the tracked lines of a sale at the weighted-average cost. Stock never goes
   * below 0: a shortfall is 409 INVENTORY_INSUFFICIENT_STOCK { lines }, unless
   * `adjustMissingStock` receives the missing quantity first.
   */
  async postSale(
    locationId: string,
    orderId: string,
    occurredAt: Date,
    lines: InventorySaleLine[],
    options: InventorySaleOptions = {},
  ): Promise<InventorySaleCost[]> {
    requireTransaction();
    const tracked = lines.filter((line) => line.trackInventory);
    const costs = new Map<string, InventorySaleCost>(
      lines.map((line) => [
        line.orderItemId,
        { orderItemId: line.orderItemId, unitCost: null, lineCost: null },
      ]),
    );
    if (tracked.length === 0) return [...costs.values()];
    const balances = await this.balanceLocks.lock(
      tracked.map((line) => line.productLocationId),
    );
    const stockBefore = this.lowStock.stockBefore(balances);
    const missing = saleShortfalls(tracked, balances);
    if (missing.length > 0) {
      const adjust = options.adjustMissingStock;
      if (!adjust)
        throw new AppException(
          ErrorCode.INVENTORY_INSUFFICIENT_STOCK,
          HttpStatus.CONFLICT,
          {
            lines: missing.map((line): StockShortfallLine => ({
              productId: line.productId,
              productName: line.productName,
              unit: line.productUnit,
              missingQuantity: line.quantity.toString(),
            })),
          },
        );
      await this.shortfalls.receive(
        locationId,
        missing,
        occurredAt,
        adjust.actor,
      );
    }
    const movements: Prisma.InventoryMovementCreateManyInput[] = [];
    for (const line of tracked) {
      const balance = balances.get(line.productLocationId)!;
      const quantity = new Prisma.Decimal(line.quantity);
      const unitCost = balance.averageUnitCost;
      const next = this.compute.nextState(
        {
          quantity: balance.quantityOnHand,
          averageUnitCost: balance.averageUnitCost,
          stockValue: balance.stockValue,
        },
        quantity.neg(),
        unitCost,
      );
      const lineCost = next.totalCost.neg();
      movements.push({
        locationId,
        productLocationId: line.productLocationId,
        orderId,
        orderItemId: line.orderItemId,
        sourceType: InventoryMovementSourceType.ORDER,
        sourceId: orderId,
        sourceLocationId: locationId,
        type: InventoryMovementType.SALE,
        productId: line.productId,
        productName: line.productName,
        productSku: line.productSku,
        quantityDelta: quantity.neg(),
        quantityBefore: balance.quantityOnHand,
        quantityAfter: next.quantity,
        averageUnitCostBefore: balance.averageUnitCost,
        averageUnitCostAfter: next.averageUnitCost,
        stockValueBefore: balance.stockValue,
        stockValueAfter: next.stockValue,
        unitCost,
        totalCost: lineCost.neg(),
        occurredAt,
        idempotencyKey: `order:${orderId}:item:${line.orderItemId}:sale`,
      });
      balance.quantityOnHand = next.quantity;
      balance.averageUnitCost = next.averageUnitCost;
      balance.stockValue = next.stockValue;
      costs.set(line.orderItemId, {
        orderItemId: line.orderItemId,
        unitCost,
        lineCost,
      });
    }
    // Movements keep their line order: one insert, sequence follows the rows.
    await this.db.inventoryMovement.createMany({ data: movements });
    for (const productLocationId of new Set(
      tracked.map((line) => line.productLocationId),
    )) {
      const balance = balances.get(productLocationId)!;
      await this.db.inventoryBalance.update({
        where: { id: balance.id },
        data: {
          quantityOnHand: balance.quantityOnHand,
          averageUnitCost: balance.averageUnitCost,
          stockValue: balance.stockValue,
        },
      });
    }
    await this.lowStock.announceDrops(stockBefore, balances);
    return [...costs.values()];
  }
}
