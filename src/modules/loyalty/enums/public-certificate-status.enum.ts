/** What a guest sees of a certificate at a location (docs/loyalty-stage1-api.md, section 7). */
export enum PublicCertificateStatus {
  ACTIVE = 'ACTIVE',
  USED = 'USED',
  EXPIRED = 'EXPIRED',
  VOIDED = 'VOIDED',
  WRONG_LOCATION = 'WRONG_LOCATION',
}
