import { Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  Subscription,
  SubscriptionPayment,
  PaymentSource,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { BrandService } from '../../../brand/services/brand.service.js';
import { AdminSubscriptionPaymentRequestedNotification } from '../../../notifications/messages/admin-subscription-payment-requested.notification.js';
import { SubscriptionPaymentReceivedNotification } from '../../../notifications/messages/subscription-payment-received.notification.js';
import { SubscriptionPaymentRequestedNotification } from '../../../notifications/messages/subscription-payment-requested.notification.js';
import { UserService } from '../../../user/services/user.service.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';
import { PaymentNextActionService } from '../../payments/services/payment-next-action.service.js';

/** Emails about payments (plan section 9.4), built for the email queue. */
@Injectable()
export class PaymentMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly subscriptions: SubscriptionService,
    private readonly brands: BrandService,
    private readonly users: UserService,
    private readonly nextActions: PaymentNextActionService,
  ) {}

  /**
   * After an owner request: the owners get a confirmation (only for INSTRUCTIONS),
   * Klendo learns about the new request.
   */
  async requested(
    payment: SubscriptionPayment,
    ownerUserId: string | null,
  ): Promise<BillingEmail[]> {
    const [recipients, brandName, subscription, owner, nextAction] =
      await Promise.all([
        this.sender.owners(payment.brandId),
        this.brands.findName(payment.brandId),
        this.subscriptions.findByBrand(payment.brandId),
        ownerUserId ? this.users.findById(ownerUserId) : null,
        this.nextActions.forPayment(payment),
      ]);
    if (!brandName || !subscription) return [];
    const base = BillingEmailFormat.payment(
      payment,
      brandName,
      subscription.timezone,
      this.links.ofPayment(payment),
    );
    const emails: BillingEmail[] = [];
    if (nextAction.type === PaymentNextActionType.INSTRUCTIONS)
      emails.push(
        ...this.sender.build(
          recipients,
          {
            ...base,
            expiresAt: nextAction.expiresAt,
          },
          (to, d) => new SubscriptionPaymentRequestedNotification(to, d),
        ),
      );
    emails.push(
      ...this.sender.build(
        this.sender.admins(),
        {
          ...base,
          ownerEmail: owner?.email ?? null,
          comment: payment.ownerComment,
          expiresAt: payment.expiresAt,
          actionLink: this.links.adminPayment(payment),
        },
        (to, d) => new AdminSubscriptionPaymentRequestedNotification(to, d),
      ),
    );
    return emails;
  }

  /** A payment was applied; a complimentary extension sends nothing. */
  async received(payment: SubscriptionPayment): Promise<BillingEmail[]> {
    if (payment.source === PaymentSource.GIFT) return [];
    const [recipients, brandName, subscription] = await Promise.all([
      this.sender.owners(payment.brandId),
      this.brands.findName(payment.brandId),
      this.subscriptions.findByBrand(payment.brandId),
    ]);
    if (!brandName || !subscription) return [];
    return this.sender.build(
      recipients,
      {
        ...BillingEmailFormat.payment(
          payment,
          brandName,
          subscription.timezone,
          this.links.ofPayment(payment),
        ),
        lastDay: lastDayOf(payment, subscription),
        ...(payment.addonKind === AiAddonPaymentKind.UPGRADE && {
          variant: 'AI_UPGRADE',
        }),
      },
      (to, d) => new SubscriptionPaymentReceivedNotification(to, d),
    );
  }
}

/** The terms of the plan and of the AI are apart; a service of ours has none. */
function lastDayOf(
  { purpose, periodEnd }: SubscriptionPayment,
  { accessEndsAt }: Subscription,
): Date | null {
  const end =
    purpose === SubscriptionPaymentPurpose.PLAN ? accessEndsAt : periodEnd;
  return end && BillingEmailFormat.lastMoment(end);
}
