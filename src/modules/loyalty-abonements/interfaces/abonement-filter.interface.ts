import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AbonementOrderBy } from '../enums/abonement-order-by.enum.js';
import { AbonementStatusFilter } from '../enums/abonement-status-filter.enum.js';

/** What narrows and orders the abonements of a brand. */
export interface AbonementFilter {
  search?: string;
  status?: AbonementStatusFilter;
  templateId?: string;
  /** The sale location. */
  locationId?: string;
  clientId?: string;
  orderBy?: AbonementOrderBy;
  orderDirection?: OrderDirection;
}
