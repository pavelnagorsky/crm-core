import {
  PaymentRefund,
  ProviderOperation,
  ProviderTransaction,
} from '@prisma/client';
import { OpenPayment } from './open-payment.interface.js';

/** A payment an administrator has to look at because of its money. */
export interface TroubledPayment {
  payment: OpenPayment;
  /** Money nobody has decided about, the oldest first. */
  unresolved: ProviderTransaction[];
  /** The last refund, when the provider has refused it. */
  declinedRefund: PaymentRefund | null;
  /** A charge of a saved card the provider has not told the end of; we go on asking. */
  lostCharge: ProviderOperation | null;
}
