/** Why a found certificate cannot pay for an order (docs/loyalty-stage1-api.md, lookup). */
export enum CertificateUnusableReason {
  EXPIRED = 'EXPIRED',
  VOIDED = 'VOIDED',
  USED = 'USED',
  WRONG_LOCATION = 'WRONG_LOCATION',
  /** The order has no lines the certificate may be spent on. */
  WRONG_SCOPE = 'WRONG_SCOPE',
}
