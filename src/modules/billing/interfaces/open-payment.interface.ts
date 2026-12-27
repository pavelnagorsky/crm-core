import {
  AiAddonPaymentKind,
  BillingPeriod,
  Prisma,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';

/** A request the platform still has to deal with: it waits for the money or has expired without it. */
export interface OpenPayment {
  id: string;
  /** Number for the payment purpose: KL-000123. */
  displayNumber: string;
  brandId: string;
  /** PENDING or EXPIRED. */
  status: SubscriptionPaymentStatus;
  purpose: SubscriptionPaymentPurpose;
  /** Null when it is not for the plan. */
  planName: string | null;
  addonKind: AiAddonPaymentKind | null;
  addonDialogs: number | null;
  billingPeriod: BillingPeriod | null;
  amount: Prisma.Decimal;
  currency: string;
  createdAt: Date;
  expiresAt: Date | null;
  /** When the payment details were sent to the client; null: not yet. */
  detailsSentAt: Date | null;
}
