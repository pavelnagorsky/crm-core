import { LoyaltySaleColumns } from './loyalty-sale-columns.interface.js';

/** Relations of the sale columns, when the row includes them. */
type SaleRelation = 'soldLocation' | 'order' | 'orderItem';

/**
 * An account row of a certificate or an abonement: its sale columns, and the sale relations it
 * includes, are not null (see `soldAccount`).
 */
export type Sold<T> = Omit<T, keyof LoyaltySaleColumns | SaleRelation> &
  LoyaltySaleColumns & { [K in Extract<keyof T, SaleRelation>]: NonNullable<T[K]> };
