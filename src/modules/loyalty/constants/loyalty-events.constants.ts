/**
 * Emitted after the commit of a payment that spent a certificate (`LoyaltyFacade.notifyRedeemed`).
 * The payload is `CertificateRedeemedEvent`; the loyalty certificates module sends the notice.
 */
export const LOYALTY_CERTIFICATE_REDEEMED_EVENT = 'loyalty.certificate.redeemed';
