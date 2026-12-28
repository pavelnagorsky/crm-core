/** What a payment would give, before it is recorded or confirmed. */
export interface PaymentPreview {
  periodStart: Date;
  periodEnd: Date;
  /** End of the access to the plan, or of the paid months of the AI. Exclusive. */
  accessUntil: Date;
  /** Local "YYYY-MM-DD" of the last day with access, inclusive. */
  lastAccessDate: string;
}
