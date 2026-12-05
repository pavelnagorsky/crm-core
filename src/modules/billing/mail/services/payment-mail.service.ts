import { Injectable } from '@nestjs/common';
import {
  SubscriptionPayment,
  SubscriptionPaymentProvider,
} from '@prisma/client';
import { BrandService } from '../../../brand/services/brand.service.js';
import { AdminSubscriptionPaymentRequestedNotification } from '../../../notifications/messages/admin-subscription-payment-requested.notification.js';
import { SubscriptionPaymentReceivedNotification } from '../../../notifications/messages/subscription-payment-received.notification.js';
import { SubscriptionPaymentRequestedNotification } from '../../../notifications/messages/subscription-payment-requested.notification.js';
import { UserService } from '../../../user/services/user.service.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';
import { PaymentNextActionService } from './payment-next-action.service.js';

/** Emails about payments (plan section 9.4), built for the email queue. */
@Injectable()
export class PaymentMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly settings: BillingSettingsService,
    private readonly subscriptions: SubscriptionService,
    private readonly brands: BrandService,
    private readonly users: UserService,
    private readonly nextActions: PaymentNextActionService,
  ) {}

  /**
   * After an owner request: the owners get the instructions (only for INSTRUCTIONS),
   * the platform admin address learns about the new request.
   */
  async requested(
    payment: SubscriptionPayment,
    ownerUserId: string | null,
  ): Promise<BillingEmail[]> {
    const [recipients, brandName, subscription, settings, owner, nextAction] =
      await Promise.all([
        this.sender.owners(payment.brandId),
        this.brands.findName(payment.brandId),
        this.subscriptions.findByBrand(payment.brandId),
        this.settings.get(),
        ownerUserId ? this.users.findById(ownerUserId) : null,
        this.nextActions.forPayment(payment),
      ]);
    if (!brandName || !subscription) return [];
    const base = BillingEmailFormat.payment(
      payment,
      brandName,
      subscription.timezone,
      this.links.billing(payment.brandId),
    );
    const emails: BillingEmail[] = [];
    if (nextAction.type === PaymentNextActionType.INSTRUCTIONS)
      emails.push(
        ...this.sender.build(
          recipients,
          {
            ...base,
            expiresAt: nextAction.expiresAt,
            instructions: nextAction.instructions,
          },
          (to, d) => new SubscriptionPaymentRequestedNotification(to, d),
        ),
      );
    if (settings.adminNotifyEmail)
      emails.push(
        ...this.sender.build(
          [{ email: settings.adminNotifyEmail, firstName: null }],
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
    if (payment.provider === SubscriptionPaymentProvider.COMPLIMENTARY)
      return [];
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
          this.links.billing(payment.brandId),
        ),
        lastDay: BillingEmailFormat.lastMoment(subscription.accessEndsAt),
      },
      (to, d) => new SubscriptionPaymentReceivedNotification(to, d),
    );
  }
}
