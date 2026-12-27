import { Money } from '../../billing/interfaces/money.interface.js';
import { ReceivedTotal } from '../../billing/interfaces/received-total.interface.js';

/** A number today and 30 days ago. */
export interface CountChange {
  current: number;
  previous: number;
}

export interface PlatformKpis {
  /** Living businesses. */
  businesses: number;
  working: CountChange;
  paying: CountChange;
  newBusinesses: CountChange;
  /** This calendar month and the whole last one. */
  receivedThisMonth: ReceivedTotal[];
  receivedLastMonth: ReceivedTotal[];
  /** «Регулярный доход»: plans and the AI together. */
  monthlyIncome: Money[];
}
