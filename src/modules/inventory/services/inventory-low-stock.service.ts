import { Injectable } from '@nestjs/common';
import { InventoryBalance, Prisma, ProductStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { StockFell } from '../events/inventory.events.js';
import { StockFellProduct } from '../interfaces/stock-fell-product.interface.js';
import { fellToMinimum } from '../rules/inventory-low-stock.rules.js';

/** Stock of the locked balances before an operation changes them. */
export type InventoryStockBefore = ReadonlyMap<string, Prisma.Decimal>;

/**
 * Publishes `StockFell` when an operation brings products down to their minimum. The operations
 * change the balances they locked in place, so the stock before is taken right after locking and
 * compared with the same balances at the end.
 */
@Injectable()
export class InventoryLowStockService {
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly db: DatabaseService,
  ) {}

  stockBefore(
    balances: ReadonlyMap<string, InventoryBalance>,
  ): InventoryStockBefore {
    return new Map(
      [...balances].map(([id, balance]) => [id, balance.quantityOnHand]),
    );
  }

  /**
   * Inside the operation's transaction, after its last movement: one event per location for the
   * active products that fell to or below their minimum.
   */
  async announceDrops(
    before: InventoryStockBefore,
    balances: ReadonlyMap<string, InventoryBalance>,
  ): Promise<void> {
    const fallen = [...balances.values()].filter((balance) => {
      const was = before.get(balance.productLocationId);
      return was !== undefined && balance.quantityOnHand.lt(was);
    });
    if (!fallen.length) return;
    const rows = await this.db.productLocation.findMany({
      where: {
        id: { in: fallen.map((balance) => balance.productLocationId) },
        trackInventory: true,
        status: ProductStatus.ACTIVE,
        product: { status: ProductStatus.ACTIVE },
      },
      select: {
        id: true,
        locationId: true,
        reorderLevel: true,
        product: { select: { id: true, name: true, unit: true } },
      },
    });
    const byLocation = new Map<string, StockFellProduct[]>();
    for (const row of rows) {
      const after = balances.get(row.id)!.quantityOnHand;
      if (!fellToMinimum(before.get(row.id)!, after, row.reorderLevel))
        continue;
      const products = byLocation.get(row.locationId) ?? [];
      products.push({
        productId: row.product.id,
        name: row.product.name,
        unit: row.product.unit,
        quantityOnHand: QuantityUtils.format(after),
        reorderLevel: QuantityUtils.format(row.reorderLevel),
      });
      byLocation.set(row.locationId, products);
    }
    for (const [locationId, products] of byLocation)
      await this.publisher.publish(StockFell, {
        locationId,
        actor: SYSTEM_ACTOR,
        data: {
          products: products.sort((a, b) => a.name.localeCompare(b.name, 'ru')),
        },
      });
  }
}
