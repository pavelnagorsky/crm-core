import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';
import { CertificateRedeemedHere } from '../../loyalty/interfaces/certificate-redeemed-here.interface.js';
import { PaymentMoneyTotals } from '../../payments/interfaces/payment-money-totals.interface.js';
import { ResolvedRange } from './resolved-range.interface.js';

/** The «Сертификаты» block of the location analytics. */
export interface CertificateAnalytics {
  range: ResolvedRange;
  movement: CertificateMovement;
  redeemedHere: CertificateRedeemedHere;
  money: PaymentMoneyTotals;
}
