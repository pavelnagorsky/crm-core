import { ClientMoneyStats } from './client-money-stats.interface.js';
import { ClientMonthStats } from './client-month-stats.interface.js';
import { ClientTopStats } from './client-top-stats.interface.js';

/** What a caller with client:read sees on top of the visits: money, months and tops. */
export interface ClientMoneyView {
  money: ClientMoneyStats[];
  monthly: ClientMonthStats[];
  top: ClientTopStats;
}
