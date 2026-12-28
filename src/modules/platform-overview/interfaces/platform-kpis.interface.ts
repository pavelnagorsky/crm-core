import { Money } from '../../billing/interfaces/money.interface.js';
import { ReceivedTotal } from '../../billing/interfaces/received-total.interface.js';
import { CountChange } from './count-change.interface.js';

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
