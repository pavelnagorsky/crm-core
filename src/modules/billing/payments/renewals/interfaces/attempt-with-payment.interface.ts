import { RenewalAttempt, SubscriptionPayment } from '@prisma/client';

export interface AttemptWithPayment extends RenewalAttempt {
  payment: Pick<SubscriptionPayment, 'status'>;
}
