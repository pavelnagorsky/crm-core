import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a brand. Subject: `BRAND`. */

export const BrandCreated = defineDomainEvent<{ brandId: string }>(
  'brand.created',
);

export const BrandUpdated = defineDomainEvent<{ brandId: string }>(
  'brand.updated',
);

export const BrandDeleted = defineDomainEvent<{ brandId: string }>(
  'brand.deleted',
);
