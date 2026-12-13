import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { BonusAccountOrderBy } from '../enums/bonus-account-order-by.enum.js';
import { BonusBalanceFilter } from '../enums/bonus-balance-filter.enum.js';

/** Search, filters and sort of the bonus accounts list and its export. */
export interface BonusAccountFilter {
  search?: string;
  levelId?: string;
  balance?: BonusBalanceFilter;
  orderBy?: BonusAccountOrderBy;
  orderDirection?: OrderDirection;
}
