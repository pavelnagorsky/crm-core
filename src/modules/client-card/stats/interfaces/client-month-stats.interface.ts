import { ClientMonthMoney } from './client-month-money.interface.js';

export interface ClientMonthStats {
  /** yyyy-MM in the zone of the request. */
  month: string;
  visits: number;
  money: ClientMonthMoney[];
}
