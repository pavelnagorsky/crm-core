import { BillingActor } from './billing-actor.interface.js';
import { PaidMoney } from './paid-money.interface.js';

/** «Оплачено» of an administrator. */
export interface ConfirmPaymentInput extends PaidMoney {
  actor: BillingActor;
}
