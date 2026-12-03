import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { LoyaltyEntryRow } from './loyalty-entry-row.interface.js';

/** A journal line for the card. */
export interface LoyaltyEntryView {
  row: LoyaltyEntryRow;
  /** ISSUE: how the sale was paid; null for the other kinds. */
  paymentMethods: PaymentMethod[] | null;
}
