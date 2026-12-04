import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a price level. Subject: `PRICE_LEVEL`. */

export const PriceLevelCreated = defineDomainEvent<{ levelId: string }>(
  'price-level.created',
);

export const PriceLevelUpdated = defineDomainEvent<{ levelId: string }>(
  'price-level.updated',
);

export const PriceLevelDeleted = defineDomainEvent<{ levelId: string }>(
  'price-level.deleted',
);

/** The level prices of many services were filled at once. */
export const PriceLevelPricesFilled = defineDomainEvent<{
  levelId: string;
  updated: number;
}>('price-level.prices-filled');
