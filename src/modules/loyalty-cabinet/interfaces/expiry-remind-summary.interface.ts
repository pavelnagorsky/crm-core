/** Who the «Напомнить всем» button reaches: over the whole list, not the page. */
export interface ExpiryRemindSummary {
  /** Clients with a phone, up to `LOYALTY_REMINDER_MAX_ACCOUNTS`. */
  accountIds: string[];
  /** Of them, already reminded within the last day. */
  recentlyReminded: Array<{ accountId: string; clientName: string | null; remindedAt: Date }>;
  /** Accounts without a phone to send to. */
  noPhone: number;
}
