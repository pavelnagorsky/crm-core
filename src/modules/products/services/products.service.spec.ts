import { NotFoundException } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { LocationService } from '../../location/services/location.service.js';
import { ProductsService } from './products.service.js';

function setup() {
  const db = {
    product: { findMany: vi.fn() },
    productCategory: { findMany: vi.fn() },
    productLocation: { findMany: vi.fn() },
  };
  const locations = { getBookingSettings: vi.fn() };
  const service = new ProductsService(
    testDb(db),
    locations as unknown as LocationService,
    createTestCache(false),
  );
  return { db, locations, service };
}

describe('ProductsService', () => {
  it('loads the public catalog only from active products offered by the active location', async () => {
    const { db, locations, service } = setup();
    locations.getBookingSettings.mockResolvedValue({
      id: 'location-1',
      brandId: 'brand-1',
    });
    db.product.findMany.mockResolvedValue([
      { id: 'offered', name: 'Shampoo', categoryId: null },
      { id: 'unoffered', name: 'Other', categoryId: null },
    ]);
    db.productCategory.findMany.mockResolvedValue([]);
    db.productLocation.findMany.mockResolvedValue([
      { productId: 'offered', retailPrice: '12.30' },
      { productId: 'inactive', retailPrice: '9.00' },
    ]);
    expect(await service.listForPublicCatalog('location-1')).toEqual([
      {
        productId: 'offered',
        retailPrice: '12.30',
        product: {
          id: 'offered',
          name: 'Shampoo',
          categoryId: null,
          category: null,
        },
      },
    ]);
    expect(db.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          brandId: 'brand-1',
          brand: { deletedAt: null },
          status: ProductStatus.ACTIVE,
          isForSale: true,
        },
      }),
    );
    expect(db.productLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          locationId: 'location-1',
          location: { deletedAt: null, brand: { deletedAt: null } },
          status: ProductStatus.ACTIVE,
          retailPrice: { not: null },
        },
      }),
    );
  });

  it('rejects an unavailable location before reading its public products', async () => {
    const { db, locations, service } = setup();
    locations.getBookingSettings.mockRejectedValue(new NotFoundException());
    await expect(
      service.listForPublicCatalog('missing'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.productLocation.findMany).not.toHaveBeenCalled();
  });

  it('sells only priced products that are for sale', async () => {
    const { db, service } = setup();
    db.productLocation.findMany.mockResolvedValue([]);

    await service.resolveForSale('location-1', ['product-1']);

    expect(db.productLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          retailPrice: { not: null },
          product: { status: ProductStatus.ACTIVE, isForSale: true },
        }),
      }),
    );
  });
});
