import { AccessLength } from './access-length.interface.js';
import { BillingActor } from './billing-actor.interface.js';

/** «Продлить доступ» without a payment. */
export interface ProlongInput extends AccessLength {
  reason: string;
  actor: BillingActor;
}
