import { PaymentMoneyStep } from './payment-money-step.interface.js';
import { PlanChangeMoneyStep } from './plan-change-money-step.interface.js';
import { RefundMoneyStep } from './refund-money-step.interface.js';

/** A moment that moved the end of what is paid with money, in the order of time. */
export type MoneyStep =
  PaymentMoneyStep | PlanChangeMoneyStep | RefundMoneyStep;
