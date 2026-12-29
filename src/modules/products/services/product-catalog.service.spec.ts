import { ProductStatus, ProductUnit } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { PrismaErrorCode } from '../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ProductAuditService } from './product-audit.service.js';
import { ProductCatalogService } from './product-catalog.service.js';
import { ProductCategoriesService } from './product-categories.service.js';

const actor = { id: 'owner-1', name: 'Owner', role: AuditActorRole.OWNER };

function setup() {
  const db = {
    $queryRaw: vi
      .fn()
      .mockResolvedValue([{ id: 'product-1', unit: ProductUnit.PIECE }]),
    product: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    productCategory: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    productLocation: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(
      (values: unknown[] | ((tx: unknown) => unknown)): unknown =>
        Array.isArray(values) ? Promise.all(values) : values(db),
    ),
  };
  const locations = {
    findById: vi.fn(),
  };
  const publisher = { publish: vi.fn() };
  const cache = createTestCache(false);
  const audit = new ProductAuditService(publisher as never);
  const service = new ProductCatalogService(
    testDb(db),
    locations as unknown as LocationService,
    cache,
    audit,
    new ProductCategoriesService(testDb(db), cache, audit),
  );
  return { db, locations, publisher, service };
}

describe('ProductCatalogService', () => {
  it('prevents changing a base unit after locations or packaging have been configured', async () => {
    const { db, service } = setup();
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      unit: ProductUnit.PIECE,
    });
    db.product.count.mockResolvedValue(1);
    await expect(
      service.update(
        'brand-1',
        'product-1',
        { unit: ProductUnit.LITER },
        actor,
      ),
    ).rejects.toBeInstanceOf(AppException);
    expect(db.product.update).not.toHaveBeenCalled();
  });
  it('normalizes optional product codes and text on create', async () => {
    const { db, service } = setup();
    db.product.create.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Shampoo',
      sku: 'SKU-1',
      barcode: '123',
      unit: 'PIECE',
    });

    await service.create(
      'brand-1',
      {
        name: ' Shampoo ',
        description: '  ',
        sku: ' sku-1 ',
        barcode: ' 123 ',
      },
      actor,
    );

    expect(db.product.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        brandId: 'brand-1',
        name: 'Shampoo',
        description: null,
        imageFileId: null,
        sku: 'SKU-1',
        barcode: '123',
      }),
    });
  });

  it('assigns one image file on product create', async () => {
    const { db, service } = setup();
    db.product.create.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Shampoo',
      imageFileId: 'file-1',
    });

    await service.create(
      'brand-1',
      { name: 'Shampoo', imageFileId: 'file-1' },
      actor,
    );

    expect(db.product.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        imageFileId: 'file-1',
      }),
    });
  });

  it('replaces or clears one image file on product update', async () => {
    const { db, service } = setup();
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      imageFileId: 'file-1',
    });
    db.product.update.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      imageFileId: null,
    });

    await service.update('brand-1', 'product-1', { imageFileId: null }, actor);

    expect(db.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: expect.objectContaining({
        imageFileId: null,
      }),
    });
  });

  it('publishes product.updated with the changed fields in the transaction of the update', async () => {
    const { db, publisher, service } = setup();
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Old',
    });
    db.product.update.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'New',
    });

    await service.update('brand-1', 'product-1', { name: 'New' }, actor);

    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'product.updated' }),
      expect.objectContaining({
        brandId: 'brand-1',
        actor,
        data: { productId: 'product-1' },
        audit: expect.objectContaining({
          entityId: 'product-1',
          eventType: 'PRODUCT_UPDATED',
          payload: {
            changes: [{ field: 'name', from: 'Old', to: 'New' }],
          },
        }),
      }),
    );
  });

  it('maps barcode uniqueness to the domain error', async () => {
    const { db, service } = setup();
    db.product.create.mockRejectedValue({
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
      meta: { target: ['brandId', 'barcode'] },
    });

    await expect(
      service.create('brand-1', { name: 'Shampoo', barcode: '123' }, actor),
    ).rejects.toBeInstanceOf(AppException);
  });

  it('only enables a product in a location from the same brand', async () => {
    const { db, locations, service } = setup();
    locations.findById.mockResolvedValue({
      id: 'location-1',
      brandId: 'brand-1',
    });
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Shampoo',
      locations: [],
      category: null,
      imageFile: null,
    });
    db.productLocation.findUnique.mockResolvedValue(null);
    db.productLocation.upsert.mockResolvedValue({
      id: 'setting-1',
      productId: 'product-1',
      locationId: 'location-1',
      retailPrice: '10.00',
      status: ProductStatus.ACTIVE,
      trackInventory: true,
      reorderLevel: '2.000',
    });

    await service.upsertLocation(
      'location-1',
      'product-1',
      {
        retailPrice: '10.00',
        status: ProductStatus.ACTIVE,
        trackInventory: true,
        reorderLevel: '2.000',
      },
      actor,
    );

    expect(db.product.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          brand: { deletedAt: null },
          id: 'product-1',
          brandId: 'brand-1',
        },
      }),
    );
    expect(db.productLocation.upsert).toHaveBeenCalledOnce();
  });

  it('does not allow inventory tracking to be disabled after activation', async () => {
    const { db, locations, service } = setup();
    locations.findById.mockResolvedValue({
      id: 'location-1',
      brandId: 'brand-1',
    });
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Shampoo',
      locations: [],
      category: null,
      imageFile: null,
    });
    db.productLocation.findUnique.mockResolvedValue({ trackInventory: true });

    await expect(
      service.upsertLocation(
        'location-1',
        'product-1',
        {
          retailPrice: '10.00',
          status: ProductStatus.ACTIVE,
          trackInventory: false,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(AppException);
    expect(db.productLocation.upsert).not.toHaveBeenCalled();
  });

  describe('product purpose', () => {
    const product = (overrides: Record<string, unknown> = {}) => ({
      id: 'product-1',
      brandId: 'brand-1',
      name: 'Shampoo',
      unit: ProductUnit.PIECE,
      isForSale: true,
      isForInternalUse: false,
      ...overrides,
    });

    function setupLocation(overrides: Record<string, unknown> = {}) {
      const context = setup();
      context.locations.findById.mockResolvedValue({
        id: 'location-1',
        brandId: 'brand-1',
      });
      context.db.product.findFirst.mockResolvedValue(product(overrides));
      context.db.$queryRaw.mockResolvedValue([product(overrides)]);
      context.db.productLocation.findUnique.mockResolvedValue(null);
      context.db.productLocation.upsert.mockResolvedValue({ id: 'setting-1' });
      return context;
    }

    it('creates products for sale by default', async () => {
      const { db, service } = setup();
      db.product.create.mockResolvedValue(product());

      await service.create('brand-1', { name: 'Shampoo' }, actor);

      expect(db.product.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          isForSale: true,
          isForInternalUse: false,
        }),
      });
    });

    it('rejects a product without any purpose', async () => {
      const { db, service } = setup();

      await expect(
        service.create(
          'brand-1',
          { name: 'Shampoo', isForSale: false, isForInternalUse: false },
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_PURPOSE_REQUIRED.code,
      });
      expect(db.product.create).not.toHaveBeenCalled();
    });

    it('rejects removing the last purpose on update', async () => {
      const { db, service } = setup();
      db.product.findFirst.mockResolvedValue(product());
      db.$queryRaw.mockResolvedValue([product()]);

      await expect(
        service.update('brand-1', 'product-1', { isForSale: false }, actor),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_PURPOSE_REQUIRED.code,
      });
      expect(db.product.update).not.toHaveBeenCalled();
    });

    it('rejects internal use while a location does not track the product, naming it', async () => {
      const { db, service } = setup();
      db.product.findFirst.mockResolvedValue(product());
      db.$queryRaw.mockResolvedValue([product()]);
      db.productLocation.findMany.mockResolvedValue([
        { location: { id: 'location-2', name: 'Центр' } },
      ]);

      await expect(
        service.update(
          'brand-1',
          'product-1',
          { isForInternalUse: true },
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY.code,
        payload: { locations: [{ id: 'location-2', name: 'Центр' }] },
      });
      expect(db.productLocation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            productId: 'product-1',
            trackInventory: false,
          }),
        }),
      );
      expect(db.product.update).not.toHaveBeenCalled();
    });

    it('allows internal use when every location tracks the product', async () => {
      const { db, service } = setup();
      db.product.findFirst.mockResolvedValue(product());
      db.$queryRaw.mockResolvedValue([product()]);
      db.productLocation.findMany.mockResolvedValue([]);
      db.product.update.mockResolvedValue(
        product({ isForSale: false, isForInternalUse: true }),
      );

      await service.update(
        'brand-1',
        'product-1',
        { isForSale: false, isForInternalUse: true },
        actor,
      );

      expect(db.product.update).toHaveBeenCalledWith({
        where: { id: 'product-1' },
        data: expect.objectContaining({
          isForSale: false,
          isForInternalUse: true,
        }),
      });
    });

    it('decides the purpose change from the locked row, not a stale read', async () => {
      const { db, service } = setup();
      db.product.findFirst.mockResolvedValue(product());
      db.$queryRaw.mockResolvedValue([
        product({ isForSale: false, isForInternalUse: true }),
      ]);
      db.product.update.mockResolvedValue(product({ isForInternalUse: true }));

      await service.update('brand-1', 'product-1', { isForSale: true }, actor);

      expect(db.product.update).toHaveBeenCalledWith({
        where: { id: 'product-1' },
        data: expect.objectContaining({
          isForSale: true,
          isForInternalUse: true,
        }),
      });
      expect(db.productLocation.findMany).not.toHaveBeenCalled();
    });

    it('requires a retail price for a product that is for sale', async () => {
      const { db, service } = setupLocation();

      await expect(
        service.upsertLocation(
          'location-1',
          'product-1',
          {
            retailPrice: null,
            status: ProductStatus.ACTIVE,
            trackInventory: true,
          },
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_RETAIL_PRICE_REQUIRED.code,
      });
      expect(db.productLocation.upsert).not.toHaveBeenCalled();
    });

    it('accepts an internal-only product without a retail price', async () => {
      const { db, service } = setupLocation({
        isForSale: false,
        isForInternalUse: true,
      });

      await service.upsertLocation(
        'location-1',
        'product-1',
        {
          retailPrice: null,
          status: ProductStatus.ACTIVE,
          trackInventory: true,
          reorderLevel: '5.000',
        },
        actor,
      );

      expect(db.productLocation.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            retailPrice: null,
            trackInventory: true,
            reorderLevel: '5.000',
          }),
        }),
      );
    });

    it('requires inventory tracking for an internal-only product', async () => {
      const { db, service } = setupLocation({
        isForSale: false,
        isForInternalUse: true,
      });

      await expect(
        service.upsertLocation(
          'location-1',
          'product-1',
          {
            retailPrice: null,
            status: ProductStatus.ACTIVE,
            trackInventory: false,
          },
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY.code,
      });
      expect(db.productLocation.upsert).not.toHaveBeenCalled();
    });

    it('requires inventory tracking for a dual-purpose product too', async () => {
      const { db, service } = setupLocation({ isForInternalUse: true });

      await expect(
        service.upsertLocation(
          'location-1',
          'product-1',
          {
            retailPrice: '10.00',
            status: ProductStatus.ACTIVE,
            trackInventory: false,
          },
          actor,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.PRODUCT_INTERNAL_USE_REQUIRES_INVENTORY.code,
      });
      expect(db.productLocation.upsert).not.toHaveBeenCalled();
    });
  });

  it('rejects a no-op status transition', async () => {
    const { db, service } = setup();
    db.product.findFirst.mockResolvedValue({
      id: 'product-1',
      brandId: 'brand-1',
      status: ProductStatus.ACTIVE,
      locations: [],
      category: null,
      imageFile: null,
    });

    await expect(
      service.changeStatus('brand-1', 'product-1', ProductStatus.ACTIVE, actor),
    ).rejects.toBeInstanceOf(AppException);
  });

  it('returns the updated product after a status transition', async () => {
    const { db, service } = setup();
    const current = {
      id: 'product-1',
      brandId: 'brand-1',
      status: ProductStatus.ACTIVE,
      locations: [],
      category: null,
      imageFile: null,
    };
    db.product.findFirst.mockResolvedValue(current);
    db.product.update.mockResolvedValue({
      ...current,
      status: ProductStatus.INACTIVE,
    });

    const result = await service.changeStatus(
      'brand-1',
      'product-1',
      ProductStatus.INACTIVE,
      actor,
    );

    expect(result.status).toBe(ProductStatus.INACTIVE);
  });
});
