import { AiAddonPaymentKind, BillingPeriod } from '@prisma/client';

/** What a payment for the AI buys, known before its row is written. */
export interface AiPaymentTerms {
  kind: AiAddonPaymentKind;
  dialogs: number;
  /** Null for UPGRADE. */
  billingPeriod: BillingPeriod | null;
  /** UPGRADE: the months counted in the amount. */
  monthIds: string[];
  paidAt: Date;
}
