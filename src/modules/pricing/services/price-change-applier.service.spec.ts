import {
  Prisma,
  PriceChangeCatalog,
  PriceChangeSkip,
  PriceChangeTarget,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import {
  PRICE_CHANGE_SYSTEM_ACTOR,
  PriceChangeApplier,
} from './price-change-applier.service.js';

const productItem = (
  id: string,
  productLocationId: string | null,
  after: string,
) => ({
  id,
  targetType: PriceChangeTarget.PRODUCT,
  serviceId: null,
  priceLevelId: null,
  staffId: null,
  bundleId: null,
  productLocationId,
  beforePrice: new Prisma.Decimal('50.00'),
  afterPrice: new Prisma.Decimal(after),
});

function setup() {
  const items = [
    productItem('i1', 'pl-1', '60.00'),
    productItem('i2', 'pl-2', '70.00'),
    productItem('i3', null, '80.00'),
  ];
  const tx = {
    priceChange: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async () => ({
        id: 'ch1',
        locationId: 'loc',
        catalog: PriceChangeCatalog.PRODUCTS,
        title: '+10%',
        items,
      })),
      update: vi.fn(async (..._args: unknown[]) => ({})),
    },
  };
  const store = {
    loadStates: vi.fn(
      async () =>
        new Map([
          ['i1', { skip: null, current: 5500 }],
          ['i2', { skip: PriceChangeSkip.NOT_FOR_SALE, current: null }],
          ['i3', { skip: PriceChangeSkip.TARGET_DELETED, current: null }],
        ]),
    ),
    writePrices: vi.fn(async (..._args: unknown[]) => undefined),
    markApplied: vi.fn(async (..._args: unknown[]) => undefined),
  };
  const cache = { invalidate: vi.fn(async () => undefined) };
  const publisher = { publish: vi.fn() };
  const applier = new PriceChangeApplier(
    store as never,
    {} as never,
    cache as never,
    publisher as never,
    testDb(),
  );
  return { applier, tx, store, cache, publisher };
}

describe('PriceChangeApplier with product rows', () => {
  it('writes the sold products and skips NOT_FOR_SALE and TARGET_DELETED, "before" is the stored price', async () => {
    const { applier, tx, store, publisher } = setup();
    const applied = await inTransaction(tx, () =>
      applier.apply('ch1', new Date(), PRICE_CHANGE_SYSTEM_ACTOR),
    );
    expect(store.writePrices.mock.calls[0][1]).toEqual([
      { itemId: 'i1', price: 6000 },
    ]);
    expect(store.markApplied.mock.calls[0][0]).toEqual([
      { itemId: 'i1', before: 5500, skip: null, rolledBack: false },
      {
        itemId: 'i2',
        before: null,
        skip: PriceChangeSkip.NOT_FOR_SALE,
        rolledBack: false,
      },
      {
        itemId: 'i3',
        before: null,
        skip: PriceChangeSkip.TARGET_DELETED,
        rolledBack: false,
      },
    ]);
    expect(tx.priceChange.update).toHaveBeenCalledWith({
      where: { id: 'ch1' },
      data: { applySkippedCount: 2 },
    });
    expect(applied).toEqual({
      changeId: 'ch1',
      locationId: 'loc',
      catalog: PriceChangeCatalog.PRODUCTS,
      title: '+10%',
      appliedCount: 1,
      applySkippedCount: 2,
    });
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'price-change.applied' }),
      expect.objectContaining({
        locationId: 'loc',
        actor: PRICE_CHANGE_SYSTEM_ACTOR,
        data: { changeId: 'ch1', catalog: PriceChangeCatalog.PRODUCTS },
        audit: expect.objectContaining({
          entityType: AuditEntity.PRODUCT_PRICE_CHANGE,
          eventType: AuditEvent.PRODUCT_PRICE_CHANGE_APPLIED,
          payload: { title: '+10%', appliedCount: 1, applySkippedCount: 2 },
        }),
      }),
    );
  });

  it('announces a product change: pricing and location products caches', async () => {
    const { applier, cache } = setup();
    await applier.announce({
      changeId: 'ch1',
      locationId: 'loc',
      catalog: PriceChangeCatalog.PRODUCTS,
      title: '+10%',
      appliedCount: 1,
      applySkippedCount: 2,
    });
    expect(cache.invalidate).toHaveBeenCalledWith(
      CacheDependency.pricing('loc'),
    );
    expect(cache.invalidate).toHaveBeenCalledWith(
      CacheDependency.locationProducts('loc'),
    );
    expect(cache.invalidate).not.toHaveBeenCalledWith(
      CacheDependency.serviceCatalog('loc'),
    );
  });
});
