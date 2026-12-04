import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Products of a location loaded from an Excel file. Subject: `PRODUCT` with the location id. */
export const ProductsImported = defineDomainEvent<{
  locationId: string;
  created: number;
  connected: number;
  receipts: number;
}>('product.imported');
