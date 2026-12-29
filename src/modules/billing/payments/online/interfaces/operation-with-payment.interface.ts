import { ProviderOperation, SubscriptionPayment } from '@prisma/client';

export interface OperationWithPayment extends ProviderOperation {
  payment: SubscriptionPayment;
}
