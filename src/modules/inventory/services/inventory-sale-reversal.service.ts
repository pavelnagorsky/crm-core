import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventoryMovementSourceType,
  InventoryMovementType,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { InventoryBalanceLockService } from './inventory-balance-lock.service.js';
import { InventoryReverseLine } from '../interfaces/inventory-reverse-line.interface.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';

@Injectable()
export class InventorySaleReversalService {
  constructor(
    private readonly compute: InventoryValuationCalculator,
    private readonly balanceLocks: InventoryBalanceLockService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * Puts sold stock of an order back: every remaining quantity (void), or the given parts of
   * its lines (a return). Lines without a sale movement (untracked) are skipped.
   */
  async reverse(
    orderId: string,
    lines?: readonly InventoryReverseLine[],
    occurredAt = actionNow(),
  ): Promise<void> {
    requireTransaction();
    const requested = lines
      ? new Map(lines.map((line) => [line.orderItemId, line]))
      : null;
    const orderItemId = requested ? { in: [...requested.keys()] } : undefined;
    if (requested?.size === 0) return;
    const originals = await this.db.inventoryMovement.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        orderId,
        orderItemId,
        type: InventoryMovementType.SALE,
      },
      orderBy: { productLocationId: 'asc' },
    });
    if (originals.length === 0) return;

    const reversed = await this.db.inventoryMovement.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        orderId,
        orderItemId,
        type: InventoryMovementType.SALE_REVERSAL,
      },
      select: { orderItemId: true, quantityDelta: true, totalCost: true },
    });
    const reversedCosts = new Map<string, Prisma.Decimal>();
    const reversedByOrderItem = new Map<string, Prisma.Decimal>();
    for (const movement of reversed) {
      if (!movement.orderItemId) continue;
      reversedCosts.set(
        movement.orderItemId,
        (reversedCosts.get(movement.orderItemId) ?? new Prisma.Decimal(0)).plus(
          movement.totalCost,
        ),
      );
      reversedByOrderItem.set(
        movement.orderItemId,
        (
          reversedByOrderItem.get(movement.orderItemId) ?? new Prisma.Decimal(0)
        ).plus(movement.quantityDelta),
      );
    }

    const pending = originals.flatMap((movement) => {
      if (!movement.orderItemId) return [];
      const soldQuantity = movement.quantityDelta.neg();
      const reversedQuantity =
        reversedByOrderItem.get(movement.orderItemId) ?? new Prisma.Decimal(0);
      const remaining = soldQuantity.minus(reversedQuantity);
      const quantity =
        requested?.get(movement.orderItemId)?.quantity ?? remaining;
      if (quantity.lte(0) || remaining.lte(0)) return [];
      if (quantity.gt(remaining)) {
        throw new AppException(
          ErrorCode.ORDER_RETURN_QUANTITY_EXCEEDS_REMAINING,
          HttpStatus.BAD_REQUEST,
        );
      }
      return [{ movement, quantity, reversedQuantity, soldQuantity }];
    });
    if (pending.length === 0) return;

    const balances = await this.balanceLocks.lock(
      pending.map((row) => row.movement.productLocationId),
    );
    for (const pendingMovement of pending) {
      const { movement, quantity, reversedQuantity, soldQuantity } =
        pendingMovement;
      const movementOrderItemId = movement.orderItemId!;
      const balance = balances.get(movement.productLocationId)!;
      const totalCost = MoneyUtils.allocateCumulative(
        movement.totalCost.neg(),
        soldQuantity,
        quantity,
        reversedQuantity,
        reversedCosts.get(movementOrderItemId) ?? new Prisma.Decimal(0),
      );
      const next = this.compute.nextState(
        {
          quantity: balance.quantityOnHand,
          averageUnitCost: balance.averageUnitCost,
          stockValue: balance.stockValue,
        },
        quantity,
        movement.unitCost,
        totalCost,
      );
      await this.db.inventoryBalance.update({
        where: { id: balance.id },
        data: {
          quantityOnHand: next.quantity,
          averageUnitCost: next.averageUnitCost,
          stockValue: next.stockValue,
        },
      });
      await this.db.inventoryMovement.create({
        data: {
          locationId: movement.locationId,
          productLocationId: movement.productLocationId,
          orderId,
          orderItemId: movementOrderItemId,
          orderReturnItemId:
            requested?.get(movementOrderItemId)?.orderReturnItemId ?? null,
          sourceType: InventoryMovementSourceType.ORDER,
          sourceId: orderId,
          sourceLocationId: movement.locationId,
          type: InventoryMovementType.SALE_REVERSAL,
          productId: movement.productId,
          productName: movement.productName,
          productSku: movement.productSku,
          quantityDelta: quantity,
          quantityBefore: balance.quantityOnHand,
          quantityAfter: next.quantity,
          averageUnitCostBefore: balance.averageUnitCost,
          averageUnitCostAfter: next.averageUnitCost,
          stockValueBefore: balance.stockValue,
          stockValueAfter: next.stockValue,
          unitCost: movement.unitCost,
          totalCost,
          occurredAt,
          idempotencyKey: `order:${orderId}:item:${movementOrderItemId}:sale-reversal:${reversedQuantity.plus(quantity).toFixed(3)}`,
          reversedMovementId:
            reversedQuantity.isZero() && quantity.equals(soldQuantity)
              ? movement.id
              : null,
        },
      });
      balance.quantityOnHand = next.quantity;
      balance.averageUnitCost = next.averageUnitCost;
      balance.stockValue = next.stockValue;
    }
  }
}
