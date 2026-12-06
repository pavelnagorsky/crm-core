/** A refund as it enters a request hash. */
export interface RefundIntentInput {
  amount: string;
  occurredAt?: string | null;
  reason?: string | null;
}
