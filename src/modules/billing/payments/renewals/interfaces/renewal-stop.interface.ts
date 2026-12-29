import { RenewalStopReason, SubscriptionPaymentPurpose } from '@prisma/client';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';

export interface RenewalStop {
  /** Absent: everything, the card is deleted then. */
  purposes?: SubscriptionPaymentPurpose[];
  reason: RenewalStopReason;
  actor: BillingActor;
  /** The words of an administrator. */
  comment?: string;
}
