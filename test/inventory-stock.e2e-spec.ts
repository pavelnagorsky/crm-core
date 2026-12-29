import { PrismaPg } from '@prisma/adapter-pg';
import {
  InventoryMovementType,
  Prisma,
  PrismaClient,
  ProductUnit,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { OrderDirection } from '../src/shared/enums/order-direction.enum.js';
import { InventorySearchOrderBy } from '../src/modules/inventory/enums/inventory-search-order-by.enum.js';
import { InventoryStockReadService } from '../src/modules/inventory/services/inventory-stock-read.service.js';

/**
 * The stock list on PostgreSQL: the outflow of 30 days, the forecast, the dead stock, the
 * filters and the tile counts. Runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

describe.skipIf(!url)('inventory stock list on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'stock e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const [hair, care] = await Promise.all(
      ['Волосы', 'Уход'].map((name) =>
        tx.productCategory.create({ data: { brandId: brand.id, name } }),
      ),
    );
    const supplier = await tx.supplier.create({
      data: { brandId: brand.id, name: 'Лоринг', normalizedName: 'лоринг' },
    });
    let keys = 0;

    async function product(
      name: string,
      categoryId: string,
      quantity: number,
      reorderLevel = 0,
      isForInternalUse = false,
    ) {
      const row = await tx.product.create({
        data: {
          brandId: brand.id,
          categoryId,
          name,
          isForInternalUse,
          unit: ProductUnit.PIECE,
          locations: {
            create: { locationId: location.id, retailPrice: 10, reorderLevel },
          },
        },
        include: { locations: true },
      });
      const productLocation = row.locations[0];
      await tx.inventoryBalance.create({
        data: {
          productLocationId: productLocation.id,
          quantityOnHand: quantity,
          averageUnitCost: 2,
          stockValue: quantity * 2,
        },
      });
      return { productId: row.id, productLocationId: productLocation.id, name };
    }

    function movement(
      item: { productId: string; productLocationId: string; name: string },
      type: InventoryMovementType,
      quantityDelta: number,
      occurredAt: Date,
      reversedMovementId?: string,
    ) {
      keys += 1;
      return tx.inventoryMovement.create({
        data: {
          locationId: location.id,
          productLocationId: item.productLocationId,
          productId: item.productId,
          productName: item.name,
          type,
          quantityDelta,
          quantityBefore: 0,
          quantityAfter: 0,
          averageUnitCostBefore: 2,
          averageUnitCostAfter: 2,
          stockValueBefore: 0,
          stockValueAfter: 0,
          unitCost: 2,
          totalCost: quantityDelta * 2,
          occurredAt,
          idempotencyKey: `key-${keys}`,
          reversedMovementId,
        },
      });
    }

    async function receipt(
      items: { productId: string; productLocationId: string; name: string }[],
    ) {
      await tx.inventoryDocument.create({
        data: {
          locationId: location.id,
          number: 1,
          supplierId: supplier.id,
          type: 'RECEIPT',
          status: 'POSTED',
          occurredAt: daysAgo(200),
          createdByName: 'Тест',
          items: {
            create: items.map((item, position) => ({
              productLocationId: item.productLocationId,
              productId: item.productId,
              productName: item.name,
              productUnit: ProductUnit.PIECE,
              quantity: 1,
              position,
            })),
          },
        },
      });
    }

    // Sold 20, 2 returned: 18 outflow, 10 on hand: 16 days.
    const sold = await product('A-sold', hair.id, 10);
    await movement(sold, InventoryMovementType.SALE, -20, daysAgo(5));
    await movement(sold, InventoryMovementType.SALE_REVERSAL, 2, daysAgo(4));
    // Written off 6 (a reversed write-off of 3 does not count), 4 on hand, minimum 5: 20 days.
    const written = await product('B-written', care.id, 4, 5, true);
    const reversed = await movement(
      written,
      InventoryMovementType.WRITE_OFF,
      -3,
      daysAgo(10),
    );
    await movement(
      written,
      InventoryMovementType.REVERSAL,
      3,
      daysAgo(9),
      reversed.id,
    );
    await movement(written, InventoryMovementType.WRITE_OFF, -6, daysAgo(3));
    // Nothing on hand, minimum 2: 0 days.
    const empty = await product('C-empty', care.id, 0, 2);
    // Never moved: dead, no forecast.
    const never = await product('D-never', hair.id, 7);
    // Last sold 100 days ago: dead, no forecast in the window.
    const old = await product('E-old', care.id, 3);
    await movement(old, InventoryMovementType.SALE, -1, daysAgo(100));
    // Sold 40 days ago: alive for the dead stock window, no forecast in 30 days.
    const slow = await product('F-slow', care.id, 5);
    await movement(slow, InventoryMovementType.SALE, -1, daysAgo(40));
    await receipt([sold, never]);

    // The test client has no pooled $transaction inside a transaction.
    const stockDb = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: typeof tx) => unknown) => run(target)
          : Reflect.get(target, key),
    });
    return {
      location,
      hair,
      supplier,
      stock: new InventoryStockReadService(testDb(stockDb)),
    };
  }

  const page = { page: 1, pageSize: 50 };
  const names = (items: { name: string }[]) => items.map((item) => item.name);

  it('counts the outflow of 30 days and the days the stock lasts', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, stock } = await world(tx);

      const { items } = await stock.search(location.id, page);
      const byName = new Map(items.map((item) => [item.name, item]));

      expect(byName.get('A-sold')).toMatchObject({ daysLeft: 16 });
      expect(byName.get('A-sold')?.soldLast30Days.toString()).toBe('18');
      expect(byName.get('B-written')).toMatchObject({ daysLeft: 20 });
      expect(byName.get('B-written')?.writtenOffLast30Days.toString()).toBe('6');
      expect(byName.get('C-empty')).toMatchObject({ daysLeft: 0 });
      expect(byName.get('D-never')?.daysLeft).toBeNull();
      expect(byName.get('E-old')?.daysLeft).toBeNull();
      expect(byName.get('F-slow')?.daysLeft).toBeNull();
    });
  });

  it('filters the dead stock, by category and by supplier', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, hair, supplier, stock } = await world(tx);

      expect(
        names((await stock.search(location.id, { ...page, deadStock: true })).items),
      ).toEqual(['D-never', 'E-old']);
      expect(
        names(
          (await stock.search(location.id, { ...page, deadStock: false })).items,
        ),
      ).toEqual(['A-sold', 'B-written', 'C-empty', 'F-slow']);
      expect(
        names(
          (await stock.search(location.id, { ...page, categoryIds: [hair.id] }))
            .items,
        ),
      ).toEqual(['A-sold', 'D-never']);
      expect(
        names(
          (await stock.search(location.id, { ...page, supplierId: supplier.id }))
            .items,
        ),
      ).toEqual(['A-sold', 'D-never']);
    });
  });

  it('sorts by the days left, products with no forecast last, and walks the export keyset', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, stock } = await world(tx);

      for (const orderDirection of ['ASC', 'DESC'] as const) {
        const filter = {
          orderBy: InventorySearchOrderBy.DAYS_LEFT,
          orderDirection: OrderDirection[orderDirection],
        };
        const { items } = await stock.search(location.id, { ...page, ...filter });
        const forecast = items.slice(0, 3).map((item) => item.daysLeft);
        expect(forecast).toEqual(orderDirection === 'ASC' ? [0, 16, 20] : [20, 16, 0]);
        expect(items.slice(3).every((item) => item.daysLeft === null)).toBe(true);

        const exported = [];
        let after = null;
        for (;;) {
          const rows = await stock.exportPage(location.id, filter, after, 2);
          exported.push(...rows);
          if (rows.length < 2) break;
          after = rows[rows.length - 1];
        }
        expect(exported.map((item) => item.productLocationId)).toEqual(
          items.map((item) => item.productLocationId),
        );
      }
    });
  });

  it('orders by the outflow of 30 days', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, stock } = await world(tx);

      const { items } = await stock.search(location.id, {
        ...page,
        orderBy: InventorySearchOrderBy.OUTFLOW_LAST_30_DAYS,
        orderDirection: OrderDirection.DESC,
      });

      expect(names(items).slice(0, 2)).toEqual(['A-sold', 'B-written']);
    });
  });

  it('gives tile counts that match the list', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, hair, stock } = await world(tx);

      const counts = await stock.counts(location.id, {});

      expect(counts).toMatchObject({
        totalCount: 6,
        lowStockCount: 2,
        outOfStockCount: 1,
        deadStockCount: 2,
      });
      expect(counts.stockValue.toFixed(2)).toBe('58.00');
      expect(
        (await stock.search(location.id, { ...page, lowStock: true })).totalItems,
      ).toBe(counts.lowStockCount);
      expect(
        (await stock.search(location.id, { ...page, deadStock: true })).totalItems,
      ).toBe(counts.deadStockCount);

      const inCategory = await stock.counts(location.id, {
        categoryIds: [hair.id],
      });
      expect(inCategory).toMatchObject({ totalCount: 2, deadStockCount: 1 });
    });
  });

  it('gives the count sheet with what is short of the minimum', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { location, stock } = await world(tx);

      const all = await stock.countSheet(location.id, {});
      expect(names(all)).toHaveLength(6);

      const low = await stock.countSheet(location.id, { lowStock: true });
      expect(names(low)).toEqual(['B-written', 'C-empty']);
      expect(low.map((item) => item.missingQuantity.toString())).toEqual(['1', '2']);
      expect(all.find((item) => item.name === 'A-sold')?.missingQuantity.toString()).toBe('0');
    });
  });
});
