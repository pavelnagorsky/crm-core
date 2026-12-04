import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A payment spent a certificate. Subject: `LOYALTY_ACCOUNT`; location of the payment. */
export const CertificateRedeemed = defineDomainEvent<{
  accountId: string;
  /** What this payment took, decimal with two digits: `15.00`. */
  amount: string;
  paymentOperationId: string;
}>('loyalty.certificate-redeemed');
