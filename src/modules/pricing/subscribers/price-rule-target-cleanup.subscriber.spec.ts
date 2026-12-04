import { PriceRuleTargetType } from '@prisma/client';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import {
  ProductCategoryDeleted,
  ProductDeleted,
} from '../../products/events/product.events.js';
import { ServiceBundleDeleted } from '../../services/events/service-bundle.events.js';
import { ServiceCategoryDeleted } from '../../services/events/service-category.events.js';
import { ServiceDeleted } from '../../services/events/service.events.js';
import { PriceRuleTargetCleanupSubscriber } from './price-rule-target-cleanup.subscriber.js';

function message<TData>(
  type: string,
  data: TData,
  scope: { brandId?: string | null; locationId?: string | null },
): DomainEventMessage<TData> {
  return {
    id: 'event-1',
    type,
    version: 1,
    occurredAt: '2026-12-04T12:00:00.000Z',
    brandId: scope.brandId ?? null,
    locationId: scope.locationId ?? null,
    actor: SYSTEM_ACTOR,
    subject: null,
    data,
  };
}

describe('PriceRuleTargetCleanupSubscriber', () => {
  const rules = { removeTargets: vi.fn(), removeBrandTargets: vi.fn() };
  const subscriber = new PriceRuleTargetCleanupSubscriber(rules as never);
  const scope = { brandId: 'brand', locationId: 'location' };

  beforeEach(() => vi.resetAllMocks());

  it('removes the targets of a deleted service in its location', async () => {
    await subscriber.onServiceDeleted(
      message(ServiceDeleted.type, { serviceId: 'item-1' }, scope),
    );
    expect(rules.removeTargets).toHaveBeenCalledWith(
      'location',
      PriceRuleTargetType.SERVICE,
      'item-1',
    );
    expect(rules.removeBrandTargets).not.toHaveBeenCalled();
  });

  it('removes the targets of a deleted service category in its location', async () => {
    await subscriber.onServiceCategoryDeleted(
      message(ServiceCategoryDeleted.type, { categoryId: 'item-1' }, scope),
    );
    expect(rules.removeTargets).toHaveBeenCalledWith(
      'location',
      PriceRuleTargetType.SERVICE_CATEGORY,
      'item-1',
    );
    expect(rules.removeBrandTargets).not.toHaveBeenCalled();
  });

  it('removes the targets of a deleted bundle in its location', async () => {
    await subscriber.onServiceBundleDeleted(
      message(ServiceBundleDeleted.type, { bundleId: 'item-1' }, scope),
    );
    expect(rules.removeTargets).toHaveBeenCalledWith(
      'location',
      PriceRuleTargetType.BUNDLE,
      'item-1',
    );
    expect(rules.removeBrandTargets).not.toHaveBeenCalled();
  });

  it('removes the targets of a deleted product in every location of the brand', async () => {
    await subscriber.onProductDeleted(
      message(
        ProductDeleted.type,
        { productId: 'item-1' },
        { brandId: 'brand' },
      ),
    );
    expect(rules.removeBrandTargets).toHaveBeenCalledWith(
      'brand',
      PriceRuleTargetType.PRODUCT,
      'item-1',
    );
    expect(rules.removeTargets).not.toHaveBeenCalled();
  });

  it('removes the targets of a deleted product category in every location of the brand', async () => {
    await subscriber.onProductCategoryDeleted(
      message(
        ProductCategoryDeleted.type,
        { categoryId: 'item-1' },
        { brandId: 'brand' },
      ),
    );
    expect(rules.removeBrandTargets).toHaveBeenCalledWith(
      'brand',
      PriceRuleTargetType.PRODUCT_CATEGORY,
      'item-1',
    );
    expect(rules.removeTargets).not.toHaveBeenCalled();
  });

  it('fails, to be retried, when the event has no location or brand', async () => {
    await expect(
      subscriber.onServiceDeleted(
        message(ServiceDeleted.type, { serviceId: 'item-1' }, {}),
      ),
    ).rejects.toThrow('no location');
    await expect(
      subscriber.onProductDeleted(
        message(ProductDeleted.type, { productId: 'item-1' }, {}),
      ),
    ).rejects.toThrow('no brand');
    expect(rules.removeTargets).not.toHaveBeenCalled();
    expect(rules.removeBrandTargets).not.toHaveBeenCalled();
  });
});
