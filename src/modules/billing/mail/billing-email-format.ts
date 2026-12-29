import {
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { SubscriptionEmailData } from '../../notifications/interfaces/subscription-email-data.interface.js';
import { PaymentReference } from '../compute/payment-reference.js';

/** Texts of an email by what is paid; the plan is the main one. */
const VARIANTS: Record<SubscriptionPaymentPurpose, string | undefined> = {
  PLAN: undefined,
  AI_CLIENT_BOOKING: 'AI',
  OTHER: 'OTHER',
};

/** How billing values look in emails. */
export class BillingEmailFormat {
  private constructor() {}

  static payment(
    payment: SubscriptionPayment,
    brandName: string,
    timezone: string,
    actionLink: string,
  ): SubscriptionEmailData {
    return {
      brandId: payment.brandId,
      brandName,
      recipientFirstName: null,
      timezone,
      actionLink,
      paymentNumber: PaymentReference.format(payment.number),
      variant: VARIANTS[payment.purpose],
      title: payment.title,
      planName: payment.planName,
      dialogs: payment.addonDialogs,
      billingPeriod: payment.billingPeriod,
      amount: BillingEmailFormat.money(payment.amount, payment.currency),
    };
  }

  static money(amount: Prisma.Decimal, currency: string): string {
    return `${MoneyUtils.format(amount)} ${currency}`;
  }

  /** A moment inside the last day before an exclusive end. */
  static lastMoment(end: Date): Date {
    return new Date(end.getTime() - 1);
  }
}
