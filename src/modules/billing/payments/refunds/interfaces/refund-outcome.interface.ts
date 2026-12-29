import { PaymentRefundAccess } from '@prisma/client';

/** What becomes of what the payment has bought. Nothing is written until `write`. */
export interface RefundOutcome {
  access: PaymentRefundAccess;
  /** Exclusive ends of the plan or of the AI; null: nothing was paid. */
  endsBefore: Date | null;
  endsAfter: Date | null;
  /** A bigger pack is taken back: from this month the size is the former one. */
  dialogs: { before: number; after: number; from: Date } | null;
  /** For the history of the subscription. */
  facts: Record<string, unknown>;
  write: () => Promise<void>;
}
