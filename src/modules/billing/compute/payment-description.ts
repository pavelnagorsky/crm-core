import {
  AiAddonPaymentKind,
  BillingPeriod,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { PaymentReference } from './payment-reference.js';

const PERIOD: Record<BillingPeriod, string> = {
  [BillingPeriod.MONTH]: 'месяц',
  [BillingPeriod.YEAR]: 'год',
};

/** What a payment is for, as the payer reads it on the page of a provider and in the bank. */
export function paymentDescription(payment: SubscriptionPayment): string {
  return `Klendo: ${subjectOf(payment)}. ${PaymentReference.format(payment.number)}`;
}

function subjectOf({
  purpose,
  planName,
  billingPeriod,
  addonKind,
  addonDialogs,
  title,
}: SubscriptionPayment): string {
  const period = billingPeriod ? ` на ${PERIOD[billingPeriod]}` : '';
  switch (purpose) {
    case SubscriptionPaymentPurpose.PLAN:
      return `тариф «${planName}»${period}`;
    case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
      return addonKind === AiAddonPaymentKind.UPGRADE
        ? `ИИ для клиентов, больше диалогов: ${addonDialogs} в месяц`
        : `ИИ для клиентов${period}, диалогов в месяц: ${addonDialogs}`;
    case SubscriptionPaymentPurpose.OTHER:
      return title!;
  }
}
