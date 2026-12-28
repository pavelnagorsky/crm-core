import { AccessLength } from './access-length.interface.js';
import { BillingActor } from './billing-actor.interface.js';

/** «Продлить доступ» without a payment. */
export interface ProlongInput extends AccessLength {
  reason: string;
  /** What the administrator saw: a repeat after a lost answer must not add the days twice. */
  knownAccessEndsAt: Date;
  actor: BillingActor;
}
