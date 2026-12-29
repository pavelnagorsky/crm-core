import { SubscriptionPayment, SubscriptionPaymentStatus } from '@prisma/client';
import { PaymentLinkWithPayments } from '../interfaces/payment-link-with-payments.interface.js';

/** Begun by a link and not finished: there is one at most. */
export const openPaymentOf = ({
  payments,
}: PaymentLinkWithPayments): SubscriptionPayment | undefined =>
  payments.find(({ status }) => status === SubscriptionPaymentStatus.PENDING);
