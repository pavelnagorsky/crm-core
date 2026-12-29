import { Injectable } from '@nestjs/common';
import {
  RenewalConsent,
  RenewalStopReason,
  SavedCard,
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { BrandService } from '../../../brand/services/brand.service.js';
import { DomainEventData } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { SubscriptionEmailData } from '../../../notifications/interfaces/subscription-email-data.interface.js';
import { SubscriptionRenewalNotification } from '../../../notifications/messages/subscription-renewal.notification.js';
import { SubscriptionRenewalStopped } from '../../events/billing.events.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { RenewalNoticeKind } from '../../interfaces/renewal-notice-kind.type.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { RenewalAttemptService } from '../../payments/renewals/services/renewal-attempt.service.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SavedCardService } from '../../payments/renewals/services/saved-card.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';

const PLAN = SubscriptionPaymentPurpose.PLAN;
const AI = SubscriptionPaymentPurpose.AI_CLIENT_BOOKING;
const Kind = SubscriptionNoticeKind;

const NOTICES: Record<
  RenewalNoticeKind,
  {
    purpose: SubscriptionPaymentPurpose;
    about: 'UPCOMING' | 'INVOICE' | 'FAILED' | 'PRICE';
  }
> = {
  [Kind.RENEWAL_UPCOMING]: { purpose: PLAN, about: 'UPCOMING' },
  [Kind.RENEWAL_INVOICED]: { purpose: PLAN, about: 'INVOICE' },
  [Kind.RENEWAL_FAILED]: { purpose: PLAN, about: 'FAILED' },
  [Kind.RENEWAL_PRICE_CHANGED]: { purpose: PLAN, about: 'PRICE' },
  [Kind.AI_RENEWAL_UPCOMING]: { purpose: AI, about: 'UPCOMING' },
  [Kind.AI_RENEWAL_INVOICED]: { purpose: AI, about: 'INVOICE' },
  [Kind.AI_RENEWAL_FAILED]: { purpose: AI, about: 'FAILED' },
  [Kind.AI_RENEWAL_PRICE_CHANGED]: { purpose: AI, about: 'PRICE' },
};

/** What auto-renewal is switched off for: the row «За что». */
const TITLES: Record<SubscriptionPaymentPurpose, string> = {
  PLAN: 'Подписка',
  AI_CLIENT_BOOKING: 'ИИ для клиентов',
  OTHER: 'Услуга',
};

/** Emails about auto-renewal: a charge is coming or waits for an invoice, it has failed, the price grows, it is switched off. */
@Injectable()
export class RenewalMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly brands: BrandService,
    private readonly consents: RenewalConsentService,
    private readonly cards: SavedCardService,
    private readonly attempts: RenewalAttemptService,
  ) {}

  static isAbout(kind: SubscriptionNoticeKind): kind is RenewalNoticeKind {
    return kind in NOTICES;
  }

  /** To the owners; none when auto-renewal was switched off meanwhile. `anchorAt`: the day of the charge, or the end of the paid period. */
  async notice(
    subscription: SubscriptionWithPlan,
    kind: RenewalNoticeKind,
    anchorAt: Date,
  ): Promise<BillingEmail[]> {
    const { id, brandId, timezone } = subscription;
    const { purpose, about } = NOTICES[kind];
    const consent = await this.consents.findWorking(id, purpose);
    if (!consent) return [];
    const [recipients, brandName, card, isUnknown] = await Promise.all([
      this.sender.owners(brandId),
      this.brands.findName(brandId),
      this.cards.findWorking(id),
      about === 'FAILED' && this.isUnknown(consent, anchorAt),
    ]);
    const isPlan = purpose === PLAN;
    const base: SubscriptionEmailData = {
      brandId,
      brandName: brandName ?? '',
      recipientFirstName: null,
      timezone,
      actionLink: this.links.ofPayment({ brandId, purpose }),
      variant: variantOf(isPlan, isUnknown ? 'UNKNOWN' : about),
      planName: isPlan ? subscription.plan?.name : null,
      dialogs: consent.addonDialogs,
      billingPeriod: consent.billingPeriod,
      amount: BillingEmailFormat.money(
        amountOf(consent, about),
        consent.currency,
      ),
    };
    const data: SubscriptionEmailData =
      about === 'INVOICE'
        ? base
        : {
            ...base,
            card: card && cardName(card),
            ...(about === 'FAILED'
              ? { retryAt: consent.nextChargeAt }
              : { chargeAt: anchorAt }),
          };
    return this.sender.build(recipients, data, create);
  }

  /** The provider has not told how the last charge ended: the money may have been taken. */
  private async isUnknown(
    consent: RenewalConsent,
    periodEnd: Date,
  ): Promise<boolean> {
    const attempts = await this.attempts.findOfPeriod(consent, periodEnd);
    return (
      attempts.at(-1)?.payment.status === SubscriptionPaymentStatus.EXPIRED
    );
  }

  /** To the owners, and to whoever gave the card and does not own the business any more. */
  async stopped(
    { brandId, timezone }: Pick<SubscriptionWithPlan, 'brandId' | 'timezone'>,
    {
      purposes,
      reason,
      cardUserId,
    }: DomainEventData<typeof SubscriptionRenewalStopped>,
  ): Promise<BillingEmail[]> {
    const [owners, holders, brandName] = await Promise.all([
      this.sender.owners(brandId),
      cardUserId ? this.sender.people([cardUserId]) : [],
      this.brands.findName(brandId),
    ]);
    const isDeleted = reason === RenewalStopReason.BRAND_DELETED;
    const data: SubscriptionEmailData = {
      brandId,
      brandName: brandName ?? '',
      recipientFirstName: null,
      timezone,
      title: purposes.map((purpose) => TITLES[purpose]).join(', '),
      stopReason: reason,
      variant: 'STOPPED',
      actionLink: this.links.ofPayment({ brandId, purpose: purposes[0] }),
    };
    // Nothing to open: the business is gone or is not theirs.
    const forgotten = { ...data, variant: 'CARD_FORGOTTEN', actionLink: '' };
    const former = holders.filter(
      ({ email }) => isDeleted || !owners.some((it) => it.email === email),
    );
    return [
      ...(isDeleted ? [] : this.sender.build(owners, data, create)),
      ...this.sender.build(former, forgotten, create),
    ];
  }
}

const create = (to: string, data: SubscriptionEmailData) =>
  new SubscriptionRenewalNotification(to, data);

/** The base texts are of a charge for the plan that is coming. */
function variantOf(isPlan: boolean, about: string): string | undefined {
  if (about === 'UPCOMING') return isPlan ? undefined : 'AI';
  return isPlan ? about : `AI_${about}`;
}

function amountOf(
  { amount, announcedAmount, newAmount }: RenewalConsent,
  about: string,
): RenewalConsent['amount'] {
  return (about === 'PRICE' ? newAmount : announcedAmount) ?? amount;
}

function cardName({ brand, last4 }: SavedCard): string | null {
  const name = brand && `${brand[0].toUpperCase()}${brand.slice(1)}`;
  return last4 ? `${name ?? ''} •• ${last4}`.trim() : null;
}
