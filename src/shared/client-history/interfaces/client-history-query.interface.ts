import { ClientHistoryOrderBy } from '../enums/client-history-order-by.enum.js';
import { OrderDirection } from '../../enums/order-direction.enum.js';

/** A page of one list of the client card history, across the active locations of the brand. */
export interface ClientHistoryQuery {
  brandId: string;
  clientId: string;
  /** Only this location; a location of another brand matches nothing. */
  locationId?: string;
  /** Start of the date filter, inclusive (UTC instant). */
  from?: Date;
  /** End of the date filter, exclusive (UTC instant). */
  to?: Date;
  orderBy: ClientHistoryOrderBy;
  direction: OrderDirection;
  page: number;
  pageSize: number;
}
