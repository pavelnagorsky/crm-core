import { Injectable } from '@nestjs/common';
import {
  PaymentRefund,
  PaymentRefundReason,
  PaymentSource,
  ProviderTransaction,
  ProviderTransactionKind,
  SubscriptionPayment,
} from '@prisma/client';
import { BrandService } from '../../../brand/services/brand.service.js';
import { SubscriptionEmailData } from '../../../notifications/interfaces/subscription-email-data.interface.js';
import { AdminOnlineMoneyNotification } from '../../../notifications/messages/admin-online-money.notification.js';
import { SubscriptionMoneyHeldNotification } from '../../../notifications/messages/subscription-money-held.notification.js';
import { SubscriptionPaymentRefundedNotification } from '../../../notifications/messages/subscription-payment-refunded.notification.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';

/** Emails about money that bought nothing, was disputed or went back. */
@Injectable()
export class OnlineMoneyMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly subscriptions: SubscriptionService,
    private readonly brands: BrandService,
  ) {}

  async notApplied(
    payment: SubscriptionPayment,
    money: ProviderTransaction,
  ): Promise<BillingEmail[]> {
    const data = await this.data(payment, money);
    const toAdmins = this.toAdmins(payment, {
      ...data,
      // Test money is nobody's money: nobody is waiting for it.
      variant: money.isTest ? 'TEST_MONEY' : undefined,
      notAppliedReason: money.reason ?? undefined,
    });
    if (money.isTest) return toAdmins;
    return [
      ...this.sender.build(
        await this.sender.owners(payment.brandId),
        data,
        (to, d) => new SubscriptionMoneyHeldNotification(to, d),
      ),
      ...toAdmins,
    ];
  }

  /**
   * We have returned the money, by hand or through the payment company; with the new last day when it has changed. Of a
   * refund past us the client knows already: they asked the bank or the payment company for it.
   */
  async refunded(
    payment: SubscriptionPayment,
    refund: PaymentRefund,
    money: ProviderTransaction | null,
    now = new Date(),
  ): Promise<BillingEmail[]> {
    if (refund.reason === PaymentRefundReason.OUTSIDE || money?.isTest)
      return [];
    const { endsBefore, endsAfter } = refund;
    const isMoved = endsBefore?.getTime() !== endsAfter?.getTime();
    const isOpen = !!endsAfter && endsAfter > now;
    return this.sender.build(
      await this.sender.owners(payment.brandId),
      {
        ...(await this.data(payment, refund)),
        variant: isMoved && !isOpen ? 'ENDED' : undefined,
        lastDay:
          isMoved && isOpen ? BillingEmailFormat.lastMoment(endsAfter) : null,
      },
      (to, d) => new SubscriptionPaymentRefundedNotification(to, d),
    );
  }

  async reversed(
    payment: SubscriptionPayment,
    money: ProviderTransaction,
  ): Promise<BillingEmail[]> {
    return this.toAdmins(payment, {
      ...(await this.data(payment, money)),
      variant:
        money.kind === ProviderTransactionKind.CHARGEBACK
          ? 'DISPUTED'
          : 'REFUNDED_OUTSIDE',
    });
  }

  /** The money was accepted, but an administrator has closed the business: only they can open it. */
  async acceptedWhileSuspended(
    payment: SubscriptionPayment,
  ): Promise<BillingEmail[]> {
    if (payment.source !== PaymentSource.ONLINE) return [];
    const { suspendedAt } = await this.subscriptions.findByBrandOrThrow(
      payment.brandId,
    );
    if (!suspendedAt) return [];
    return this.toAdmins(payment, {
      ...(await this.data(payment, payment)),
      variant: 'SUSPENDED',
    });
  }

  private toAdmins(
    payment: SubscriptionPayment,
    data: SubscriptionEmailData,
  ): BillingEmail[] {
    return this.sender.build(
      this.sender.admins(),
      { ...data, actionLink: this.links.adminPayment(payment) },
      (to, d) => new AdminOnlineMoneyNotification(to, d),
    );
  }

  /** The amount is what has moved, not what was asked for. */
  private async data(
    payment: SubscriptionPayment,
    { amount, currency }: Pick<ProviderTransaction, 'amount' | 'currency'>,
  ): Promise<SubscriptionEmailData> {
    const [brandName, subscription] = await Promise.all([
      this.brands.findName(payment.brandId),
      this.subscriptions.findByBrandOrThrow(payment.brandId),
    ]);
    return {
      ...BillingEmailFormat.payment(
        payment,
        brandName ?? '',
        subscription.timezone,
        this.links.ofPayment(payment),
      ),
      amount: BillingEmailFormat.money(amount, currency),
    };
  }
}
