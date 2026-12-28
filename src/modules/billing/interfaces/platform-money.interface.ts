import { Money } from './money.interface.js';
import { ReceivedTotal } from './received-total.interface.js';

/** Money of the platform. Currencies never add up: every list has one entry a currency. */
export interface PlatformMoney {
  /** «Получено» in the period, by currency and purpose. */
  received: ReceivedTotal[];
  /** «Регулярный доход» a month from the plans, today. */
  planIncome: Money[];
  /** «Регулярный доход» a month from the packs of the AI, today. */
  aiIncome: Money[];
  /** «Платят» today. */
  payingCount: number;
}
