import {
  BillingPeriod,
  RenewalProblem,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';

/** What a business would buy next if it simply went on with what it has. */
export interface RenewalOffer {
  purpose: SubscriptionPaymentPurpose;
  planId: string | null;
  planName: string | null;
  addonDialogs: number | null;
  billingPeriod: BillingPeriod;
  /** On the day of the next charge; null: not sold any more. */
  price: SubscriptionPrice | null;
  /** Agreed with this business alone. */
  hasOwnPrice: boolean;
  /** Of what is paid now, exclusive. */
  periodEnd: Date;
  /** Nothing is charged from then on. */
  graceEndsAt: Date;
  /** Why it cannot be bought by itself, whoever agrees. */
  problem: RenewalProblem | null;
}
