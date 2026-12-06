/** What identifies a void request for the idempotency check; the key itself is not part of it. */
export interface VoidIntent {
  accountId: string;
  reason: string;
  refund: {
    amount: string;
    occurredAt: string | null;
  } | null;
}
