import { PriceChangeCatalog } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * Facts of a stored price change of either catalog. Subject: `SERVICE_PRICE_CHANGE` or
 * `PRODUCT_PRICE_CHANGE` by the catalog.
 */
interface PriceChangeData {
  changeId: string;
  catalog: PriceChangeCatalog;
}

/** A rule change stored with a date, waiting for it. */
export const PriceChangeScheduled = defineDomainEvent<PriceChangeData>(
  'price-change.scheduled',
);

/** Prices loaded from a file, stored with a date or applied at once. */
export const PriceChangeImported = defineDomainEvent<PriceChangeData>(
  'price-change.imported',
);

/** The change came into force: by the user at once, or by the schedule (actor SYSTEM). */
export const PriceChangeApplied = defineDomainEvent<PriceChangeData>(
  'price-change.applied',
);

export const PriceChangeCancelled = defineDomainEvent<PriceChangeData>(
  'price-change.cancelled',
);

export const PriceChangeRolledBack = defineDomainEvent<PriceChangeData>(
  'price-change.rolled-back',
);
