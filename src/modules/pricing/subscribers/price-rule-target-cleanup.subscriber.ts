import { Injectable } from '@nestjs/common';
import { PriceRuleTargetType } from '@prisma/client';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import {
  ProductCategoryDeleted,
  ProductDeleted,
} from '../../products/events/product.events.js';
import { ServiceBundleDeleted } from '../../services/events/service-bundle.events.js';
import { ServiceCategoryDeleted } from '../../services/events/service-category.events.js';
import { ServiceDeleted } from '../../services/events/service.events.js';
import { PRICING_EVENTS_QUEUE } from '../constants/pricing-events.constants.js';
import { PriceRulesService } from '../services/price-rules.service.js';

type Message<E> = DomainEventMessage<DomainEventData<E>>;

/**
 * Deleted services, categories and bundles of a location, and deleted products and product
 * categories of a brand: the rules that targeted them lose those targets (the rules stay).
 * Removing targets twice is harmless, so a repeated event does no harm.
 */
@Injectable()
@DomainEventSubscriber(PRICING_EVENTS_QUEUE)
export class PriceRuleTargetCleanupSubscriber {
  constructor(private readonly rules: PriceRulesService) {}

  @OnDomainEvent(ServiceDeleted)
  async onServiceDeleted(event: Message<typeof ServiceDeleted>): Promise<void> {
    await this.removeFromLocation(
      event,
      PriceRuleTargetType.SERVICE,
      event.data.serviceId,
    );
  }

  @OnDomainEvent(ServiceCategoryDeleted)
  async onServiceCategoryDeleted(
    event: Message<typeof ServiceCategoryDeleted>,
  ): Promise<void> {
    await this.removeFromLocation(
      event,
      PriceRuleTargetType.SERVICE_CATEGORY,
      event.data.categoryId,
    );
  }

  @OnDomainEvent(ServiceBundleDeleted)
  async onServiceBundleDeleted(
    event: Message<typeof ServiceBundleDeleted>,
  ): Promise<void> {
    await this.removeFromLocation(
      event,
      PriceRuleTargetType.BUNDLE,
      event.data.bundleId,
    );
  }

  /** Products are brand-wide: targets go in every location of the brand. */
  @OnDomainEvent(ProductDeleted)
  async onProductDeleted(event: Message<typeof ProductDeleted>): Promise<void> {
    await this.removeFromBrand(
      event,
      PriceRuleTargetType.PRODUCT,
      event.data.productId,
    );
  }

  @OnDomainEvent(ProductCategoryDeleted)
  async onProductCategoryDeleted(
    event: Message<typeof ProductCategoryDeleted>,
  ): Promise<void> {
    await this.removeFromBrand(
      event,
      PriceRuleTargetType.PRODUCT_CATEGORY,
      event.data.categoryId,
    );
  }

  private async removeFromLocation(
    event: DomainEventMessage,
    targetType: PriceRuleTargetType,
    targetId: string,
  ): Promise<void> {
    if (!event.locationId)
      throw new Error(`Domain event ${event.type} has no location`);
    await this.rules.removeTargets(event.locationId, targetType, targetId);
  }

  private async removeFromBrand(
    event: DomainEventMessage,
    targetType: PriceRuleTargetType,
    targetId: string,
  ): Promise<void> {
    if (!event.brandId)
      throw new Error(`Domain event ${event.type} has no brand`);
    await this.rules.removeBrandTargets(event.brandId, targetType, targetId);
  }
}
