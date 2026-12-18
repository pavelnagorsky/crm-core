import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a location. Subject: `LOCATION`. */

export const LocationCreated = defineDomainEvent<{ locationId: string }>(
  'location.created',
);

/** Profile or settings changed, payment tracking included. */
export const LocationUpdated = defineDomainEvent<{ locationId: string }>(
  'location.updated',
);

export const LocationPriceRoundingUpdated = defineDomainEvent<{
  locationId: string;
}>('location.price-rounding-updated');

export const LocationDeleted = defineDomainEvent<{ locationId: string }>(
  'location.deleted',
);

/** The week or special hours changed (docs/resources-rental-tech.md, 8.2). */
export const LocationHoursUpdated = defineDomainEvent<{ locationId: string }>(
  'location.hours-updated',
);
