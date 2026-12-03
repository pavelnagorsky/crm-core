import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';

/** How the money part of a payment is split between the methods, as entered. */
export interface PaymentSplit {
  /** Null or absent when certificates cover the whole payment (or money is not tracked). */
  method?: PaymentInputMethod | null;
  /** Canonical 2dp strings; set only for MIXED. */
  cashAmount?: string | null;
  cardAmount?: string | null;
}
