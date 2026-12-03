/** Status filter of the list: the stored statuses and the derived «Истекает». */
export enum CertificateStatusFilter {
  ACTIVE = 'ACTIVE',
  USED = 'USED',
  EXPIRED = 'EXPIRED',
  VOIDED = 'VOIDED',
  /** ACTIVE with at most 14 days left in the zone of the account. */
  EXPIRING = 'EXPIRING',
}
