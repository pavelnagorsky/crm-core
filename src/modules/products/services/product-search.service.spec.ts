import { ProductStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ProductLocationSearchOrderBy } from '../enums/product-location-search-order-by.enum.js';
import { ProductPurpose } from '../enums/product-purpose.enum.js';
import { ProductSearchService } from './product-search.service.js';

function setup() {
  const db = {
    product: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    productLocation: { findMany: vi.fn(), count: vi.fn() },
    $transaction: vi.fn((values: unknown[]) => Promise.all(values)),
  };
  const service = new ProductSearchService(testDb(db));
  return { db, service };
}

describe('ProductSearchService', () => {
  it('orders location products by the nested product name', async () => {
    const { db, service } = setup();
    db.productLocation.findMany.mockResolvedValue([]);
    db.productLocation.count.mockResolvedValue(0);

    await service.searchLocation('location-1', {
      page: 1,
      pageSize: 25,
      orderBy: ProductLocationSearchOrderBy.NAME,
    });

    expect(db.productLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ product: { name: 'desc' } }, { id: 'desc' }],
      }),
    );
  });

  it('filters location products by product ids', async () => {
    const { db, service } = setup();
    db.productLocation.findMany.mockResolvedValue([]);
    db.productLocation.count.mockResolvedValue(0);

    await service.searchLocation('location-1', {
      page: 1,
      pageSize: 25,
      productIds: ['product-1', 'product-2'],
    });

    expect(db.productLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          locationId: 'location-1',
          productId: { in: ['product-1', 'product-2'] },
        }),
      }),
    );
  });

  it('offers only priced products under the sale filter at a location', async () => {
    const { db, service } = setup();
    db.productLocation.findMany.mockResolvedValue([]);
    db.productLocation.count.mockResolvedValue(0);

    await service.searchLocation('location-1', {
      page: 1,
      pageSize: 25,
      purpose: ProductPurpose.SALE,
    });

    expect(db.productLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          retailPrice: { not: null },
          product: { isForSale: true },
        }),
      }),
    );
  });

  it.each([
    [ProductPurpose.SALE, { isForSale: true }],
    [ProductPurpose.INTERNAL, { isForInternalUse: true }],
  ])(
    'filters location products by purpose %s',
    async (purpose, condition) => {
      const { db, service } = setup();
      db.productLocation.findMany.mockResolvedValue([]);
      db.productLocation.count.mockResolvedValue(0);

      await service.searchLocation('location-1', {
        page: 1,
        pageSize: 25,
        purpose,
        search: 'sham',
      });

      expect(db.productLocation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            product: expect.objectContaining({
              ...condition,
              OR: expect.any(Array),
            }),
          }),
        }),
      );
    },
  );

  it('filters brand products by purpose', async () => {
    const { db, service } = setup();
    db.product.findMany.mockResolvedValue([]);
    db.product.count.mockResolvedValue(0);

    await service.search('brand-1', {
      page: 1,
      pageSize: 25,
      purpose: ProductPurpose.INTERNAL,
    });

    expect(db.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isForInternalUse: true }),
      }),
    );
  });

  it('counts products by status for the same search filters', async () => {
    const { db, service } = setup();
    db.product.groupBy.mockResolvedValue([
      { status: ProductStatus.ACTIVE, _count: { _all: 4 } },
    ]);

    const counts = await service.getStatusCounts('brand-1', {
      search: ' sham ',
      categoryId: 'category-1',
    });

    expect(db.product.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: {
        brand: { deletedAt: null },
        brandId: 'brand-1',
        categoryId: 'category-1',
        OR: [
          { name: { contains: 'sham', mode: 'insensitive' } },
          { sku: { contains: 'sham', mode: 'insensitive' } },
          { barcode: { contains: 'sham', mode: 'insensitive' } },
        ],
      },
      _count: { _all: true },
    });
    expect(counts).toEqual([
      { status: ProductStatus.ACTIVE, count: 4 },
      { status: ProductStatus.INACTIVE, count: 0 },
    ]);
  });
});
