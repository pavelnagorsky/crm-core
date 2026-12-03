import { SoldCertificate } from '../../loyalty/interfaces/sold-certificate.interface.js';
import { OrderPaymentTotals } from '../../payments/interfaces/order-payment-totals.interface.js';

/** What `OrderResponseDto` is built from besides the order itself. */
export interface OrderPaymentView {
  /** Active journal of the order; null when nothing is recorded. */
  totals: OrderPaymentTotals | null;
  /** The order is in payment tracking of its location. */
  tracked: boolean;
  /** Certificates sold by the CERTIFICATE lines of the order, by order item id. */
  certificates: ReadonlyMap<string, SoldCertificate>;
}
