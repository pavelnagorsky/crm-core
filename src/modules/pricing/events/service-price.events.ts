import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** The level or personal prices of one service changed. Subject: `SERVICE`. */
export const ServicePricesUpdated = defineDomainEvent<{ serviceId: string }>(
  'service.prices-updated',
);

/** The personal prices of one master changed. Subject: `STAFF`. */
export const StaffPricesUpdated = defineDomainEvent<{ staffId: string }>(
  'staff.prices-updated',
);
