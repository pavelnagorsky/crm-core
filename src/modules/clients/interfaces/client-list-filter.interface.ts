import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';
import { ClientSearchOrderBy } from '../enums/client-search-order-by.enum.js';
import { ClientSegment } from '../enums/client-segment.enum.js';

/** Filters and order of the client list, its export and the booking lookup. */
export interface ClientListFilter {
  search?: string;
  /** Phone digits: matches only, the numbers that start with them first. */
  phone?: string;
  banned?: boolean;
  acquisitionSources?: TrafficSource[];
  segment?: ClientSegment;
  birthdayWindow?: ClientBirthdayWindow;
  /** `YYYY-MM-DD`, the day segments and birthdays are counted on. */
  today?: string;
  /** Clients with a completed visit to any of these masters. */
  staffIds?: string[];
  /** Currency of the spend column. */
  currency?: string;
  orderBy?: ClientSearchOrderBy;
  orderDirection?: OrderDirection;
}
