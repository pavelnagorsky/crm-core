import {
  ProviderOperation,
  RenewalAttempt,
  SubscriptionPayment,
} from '@prisma/client';

export interface AttemptWithPayment extends RenewalAttempt {
  payment: Pick<SubscriptionPayment, 'status'> & {
    /** The charge itself. */
    operations: Pick<ProviderOperation, 'state'>[];
  };
}
