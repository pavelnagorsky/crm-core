/** What one run of the expiry job did. */
export interface CertificateExpiryResult {
  /** EXPIRE lines written: ACTIVE accounts whose last day passed with a balance. */
  expired: number;
  /** Accounts that became USED without a line (balance 0). */
  used: number;
  /** Accounts that got an expiring notice by at least one channel. */
  notified: number;
}
