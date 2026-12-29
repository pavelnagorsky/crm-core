import {
  BillingPeriod,
  NotAppliedReason,
  RenewalStopReason,
} from '@prisma/client';

/** Data of the platform billing emails (plan section 9.4). Absent fields hide their rows. */
export interface SubscriptionEmailData {
  brandId: string;
  brandName: string;
  recipientFirstName: string | null;
  /** Subscription timezone: dates are shown as its local days. */
  timezone: string;
  actionLink: string;
  /** Text variant of the template, e.g. PENDING when a payment request is open. */
  variant?: string;
  daysLeft?: number | null;
  planName?: string | null;
  /** The plan is a suggestion for the trial end, not the current one. */
  suggestedPlan?: boolean;
  /** A service of ours paid apart: what it is called. */
  title?: string | null;
  /** AI for clients: dialogues a month. */
  dialogs?: number | null;
  billingPeriod?: BillingPeriod | null;
  /** "39.00 BYN". */
  amount?: string | null;
  /** "KL-000123". */
  paymentNumber?: string | null;
  expiresAt?: Date | null;
  /** A moment within the last day with access. */
  lastDay?: Date | null;
  /** When the saved card will be charged. */
  chargeAt?: Date | null;
  /** The next try after a refusal of the bank. */
  retryAt?: Date | null;
  /** "Visa •• 4242". */
  card?: string | null;
  /** Why auto-renewal was switched off. */
  stopReason?: RenewalStopReason;
  /** A moment within the last day of the grace period. */
  graceLastDay?: Date | null;
  comment?: string | null;
  /** Why money that came online bought nothing. */
  notAppliedReason?: NotAppliedReason;
  ownerEmail?: string | null;
  /** «Анна Петрова»; admin emails about the «Сеть» plan. */
  ownerName?: string | null;
  ownerPhone?: string | null;
  /** Active staff and open locations of the brand; admin emails about the «Сеть» plan. */
  staffCount?: number;
  locationCount?: number;
}
