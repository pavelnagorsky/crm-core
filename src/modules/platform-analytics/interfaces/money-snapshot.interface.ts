import { Money } from '../../billing/interfaces/money.interface.js';
import { ReceivedMonthTotal } from '../../billing/interfaces/received-month-total.interface.js';
import { ReceivedTotal } from '../../billing/interfaces/received-total.interface.js';
import { AnalyticsChange } from './analytics-change.interface.js';
import { AnalyticsLossFact } from './analytics-loss-fact.interface.js';
import { AnalyticsPlan } from './analytics-plan.interface.js';
import { AnalyticsSnapshot } from './analytics-snapshot.interface.js';

export interface MoneySnapshot extends AnalyticsSnapshot {
  testBrandIds: string[];
  received: ReceivedMonthTotal[];
  previousReceived: ReceivedTotal[] | null;
  monthlyIncome: Money[];
  expected: Money[];
  paying: AnalyticsChange;
  businesses: number;
  plans: AnalyticsPlan[];
  /** All of the period, the latest first. */
  lost: AnalyticsLossFact[];
}
