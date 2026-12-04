import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a supplier of a brand. Subject: `SUPPLIER`. */

export const SupplierCreated = defineDomainEvent<{ supplierId: string }>(
  'supplier.created',
);

export const SupplierUpdated = defineDomainEvent<{ supplierId: string }>(
  'supplier.updated',
);

export const SupplierDeactivated = defineDomainEvent<{ supplierId: string }>(
  'supplier.deactivated',
);
