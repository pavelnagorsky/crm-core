import { Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { COUNT_SHEET_MAX_ROWS, InventoryStockReadService } from './inventory-stock-read.service.js';

function setup(rows: unknown[]) {
  const db = { $queryRaw: vi.fn().mockResolvedValue(rows) };
  return { service: new InventoryStockReadService(testDb(db)), db };
}

const row = (index: number) => ({
  productId: `product-${index}`,
  productLocationId: `pl-${index}`,
  name: `Товар ${index}`,
  quantityOnHand: new Prisma.Decimal(1),
  reorderLevel: new Prisma.Decimal(3),
  missingQuantity: new Prisma.Decimal(2),
});

describe('InventoryStockReadService count sheet (W8)', () => {
  it('returns the rows of the query', async () => {
    const { service } = setup([row(1), row(2)]);

    const items = await service.countSheet('location-1', {});

    expect(items.map((item) => item.productId)).toEqual([
      'product-1',
      'product-2',
    ]);
  });

  it('asks for the low stock only when the filter is set, and for one row over the limit', async () => {
    const all = setup([]);
    await all.service.countSheet('location-1', {});
    const low = setup([]);
    await low.service.countSheet('location-1', { lowStock: true });

    const conditions = (db: typeof all.db) =>
      (db.$queryRaw.mock.calls[0][1] as Prisma.Sql).values;
    expect(conditions(all.db)).not.toContain(true);
    expect(conditions(low.db)).toContain(true);
    expect(low.db.$queryRaw.mock.calls[0]).toContain(COUNT_SHEET_MAX_ROWS + 1);
  });

  it('refuses more rows than the limit with a 400', async () => {
    const { service } = setup(
      Array.from({ length: COUNT_SHEET_MAX_ROWS + 1 }, (_, index) => row(index)),
    );

    await expect(service.countSheet('location-1', {})).rejects.toMatchObject({
      errorCode: 'INVENTORY_COUNT_SHEET_TOO_LARGE',
    });
  });

  it('accepts the limit itself', async () => {
    const { service } = setup(
      Array.from({ length: COUNT_SHEET_MAX_ROWS }, (_, index) => row(index)),
    );

    expect(await service.countSheet('location-1', {})).toHaveLength(
      COUNT_SHEET_MAX_ROWS,
    );
  });
});

describe('InventoryStockReadService counts (W7)', () => {
  it('returns the value of the stock and the dead stock next to the counts', async () => {
    const { service, db } = setup([
      {
        totalCount: 6n,
        lowStockCount: 2n,
        outOfStockCount: 1n,
        stockValue: new Prisma.Decimal('58.00'),
        deadStockCount: 2n,
      },
    ]);
    db.$queryRaw.mockResolvedValueOnce([
      {
        totalCount: 6n,
        lowStockCount: 2n,
        outOfStockCount: 1n,
        stockValue: new Prisma.Decimal('58.00'),
        deadStockCount: 2n,
      },
    ]);

    const counts = await service.counts('location-1', {});

    expect(counts).toMatchObject({
      totalCount: 6,
      lowStockCount: 2,
      outOfStockCount: 1,
      deadStockCount: 2,
    });
    expect(counts.stockValue.toFixed(2)).toBe('58.00');
  });
});
