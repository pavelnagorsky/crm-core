import { Injectable } from '@nestjs/common';
import { InventoryBalance, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';

@Injectable()
export class InventoryBalanceLockService {
  constructor(private readonly db: DatabaseService) {}

  async lock(
    productLocationIds: string[],
  ): Promise<Map<string, InventoryBalance>> {
    requireTransaction();
    const ids = [...new Set(productLocationIds)].sort();
    for (const productLocationId of ids) {
      await this.db.inventoryBalance.upsert({
        where: { productLocationId },
        create: { productLocationId },
        update: {},
      });
    }
    const rows = await this.db.$queryRaw<InventoryBalance[]>(Prisma.sql`
      SELECT * FROM "InventoryBalance"
      WHERE "productLocationId" IN (${Prisma.join(ids)})
      ORDER BY "productLocationId"
      FOR UPDATE
    `);
    return new Map(rows.map((row) => [row.productLocationId, row]));
  }
}
