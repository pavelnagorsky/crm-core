import { RenewalConsent } from '@prisma/client';
import { AttemptWithPayment } from '../../payments/renewals/interfaces/attempt-with-payment.interface.js';
import { RenewalOffer } from './renewal-offer.interface.js';

export interface RenewalQuestion {
  consent: RenewalConsent;
  /** Null: there is nothing to go on with. */
  offer: RenewalOffer | null;
  /** By this consent for the period after `offer.periodEnd`, the oldest first. */
  attempts: AttemptWithPayment[];
  /** The provider of the card is set and can charge it. */
  canCharge: boolean;
  /** Something goes on with the money now: nothing is charged until it ends. */
  isHeld: boolean;
  /** Held by a request to the manager: the owners are told that we wait for the money. */
  isInvoiced: boolean;
  /** Held by a charge that nobody knows the end of. */
  isLost: boolean;
  timezone: string;
  now: Date;
}
