export interface Undocumented {
  now: Date;
  /** Payments touched later are left to the people who open them. */
  settledAt: Date;
  /** Older receipts nobody could copy are given up. */
  receiptsSince: Date;
  after: string;
  take: number;
}
