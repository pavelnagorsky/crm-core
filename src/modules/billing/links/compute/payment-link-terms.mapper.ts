import { SubscriptionPaymentPurpose } from '@prisma/client';
import { PaymentLinkOffer } from '../interfaces/payment-link-offer.type.js';
import { PaymentLinkTerms } from '../interfaces/payment-link-terms.type.js';

export class PaymentLinkTermsMapper {
  private constructor() {}

  static of(offer: PaymentLinkOffer): PaymentLinkTerms {
    const { countryCode, currency, amount } = offer.price;
    const terms: PaymentLinkTerms = {
      purpose: offer.purpose,
      planId: null,
      planName: null,
      billingPeriod: null,
      addonKind: null,
      addonDialogs: null,
      title: null,
      countryCode,
      currency,
      amount,
    };
    switch (offer.purpose) {
      case SubscriptionPaymentPurpose.PLAN:
        return {
          ...terms,
          planId: offer.plan.id,
          planName: offer.plan.name,
          billingPeriod: offer.billingPeriod,
        };
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
        return {
          ...terms,
          billingPeriod: offer.quote.billingPeriod,
          addonKind: offer.quote.kind,
          addonDialogs: offer.quote.dialogs,
        };
      case SubscriptionPaymentPurpose.OTHER:
        return { ...terms, title: offer.title };
    }
  }

  /** The link still sells the same for the same money. */
  static isSame(link: PaymentLinkTerms, offer: PaymentLinkOffer): boolean {
    const today = PaymentLinkTermsMapper.of(offer);
    return (
      link.amount.eq(today.amount) &&
      link.currency === today.currency &&
      link.planId === today.planId &&
      link.billingPeriod === today.billingPeriod &&
      link.addonKind === today.addonKind &&
      link.addonDialogs === today.addonDialogs
    );
  }
}
