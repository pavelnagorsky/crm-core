import { Injectable } from '@nestjs/common';
import { InventoryBalance, Prisma, ProductStatus } from '@prisma/client';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';
import { StaffNoticeProduct } from '../../staff-notifications/interfaces/staff-notice-product.interface.js';
import { StaffNotificationsFacade } from '../../staff-notifications/staff-notifications.facade.js';
import { fellToMinimum } from '../rules/inventory-low-stock.rules.js';

/** Stock of the locked balances before an operation changes them. */
export type InventoryStockBefore = ReadonlyMap<string, Prisma.Decimal>;

/**
 * Tells staff when an operation brings products down to their minimum. The operations change the
 * balances they locked in place, so the stock before is taken right after locking and compared
 * with the same balances at the end.
 */
@Injectable()
export class InventoryLowStockService {
  constructor(private readonly staffNotifications: StaffNotificationsFacade) {}

  stockBefore(
    balances: ReadonlyMap<string, InventoryBalance>,
  ): InventoryStockBefore {
    return new Map(
      [...balances].map(([id, balance]) => [id, balance.quantityOnHand]),
    );
  }

  /**
   * Inside the operation's transaction, after its last movement: one notice per location for the
   * active products that fell to or below their minimum.
   */
  async announceDrops(
    tx: Prisma.TransactionClient,
    before: InventoryStockBefore,
    balances: ReadonlyMap<string, InventoryBalance>,
  ): Promise<void> {
    const fallen = [...balances.values()].filter((balance) => {
      const was = before.get(balance.productLocationId);
      return was !== undefined && balance.quantityOnHand.lt(was);
    });
    if (!fallen.length) return;
    const rows = await tx.productLocation.findMany({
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
        product: { select: { name: true, unit: true } },
      },
    });
    const byLocation = new Map<string, StaffNoticeProduct[]>();
    for (const row of rows) {
      const after = balances.get(row.id)!.quantityOnHand;
      if (!fellToMinimum(before.get(row.id)!, after, row.reorderLevel))
        continue;
      const products = byLocation.get(row.locationId) ?? [];
      products.push({
        name: row.product.name,
        unit: row.product.unit,
        quantityOnHand: QuantityUtils.format(after),
        reorderLevel: QuantityUtils.format(row.reorderLevel),
      });
      byLocation.set(row.locationId, products);
    }
    for (const [locationId, products] of byLocation)
      await this.staffNotifications.lowStock(locationId, products, tx);
  }
}
