import { OpenPaymentsTotal } from './open-payments-total.interface.js';
import { ReceivedTotal } from './received-total.interface.js';

export interface PaymentsSummary {
  previousFrom: Date;
  previousTo: Date;
  received: ReceivedTotal[];
  previousReceived: ReceivedTotal[];
  /** Today, whatever the period. */
  open: OpenPaymentsTotal[];
}
