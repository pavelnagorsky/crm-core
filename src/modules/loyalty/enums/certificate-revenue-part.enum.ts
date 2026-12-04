/** The three parts of the certificate adjustment of dashboard revenue (docs/loyalty-stage1-api.md, section 10). */
export enum CertificateRevenuePart {
  /** Certificates sold: revenue on the day of the sale. */
  SALE = 'SALE',
  /** Paid by certificates, net of refunds to them: the revenue was counted at the sale. */
  REDEEMED = 'REDEEMED',
  /** Money paid back when a certificate was voided: `refundAmount` of its VOID line. */
  VOID_REFUND = 'VOID_REFUND',
}
