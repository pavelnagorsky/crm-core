/** The status filter of the mailing log (docs/mailings-api.md, section 3.7). */
export enum MailingSendStatusFilter {
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
  CANCELLED = 'CANCELLED',
}
