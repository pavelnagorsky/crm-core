import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { IFrontendConfig } from '../../../../config/interfaces/frontend-config.interface.js';
import { PaymentReference } from '../../compute/payment-reference.js';

/** Frontend links of billing pages, for emails and provider return URLs. */
@Injectable()
export class BillingLinkService {
  private readonly domain: string;

  constructor(config: ConfigService) {
    this.domain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  billing(brandId: string): string {
    return new URL(`/app/brands/${brandId}/billing`, this.domain).toString();
  }

  /** The billing page that sends the «Сеть» request when it opens. */
  customPlanRequest(brandId: string): string {
    const url = new URL(this.billing(brandId));
    url.searchParams.set('request', 'custom-plan');
    return url.toString();
  }

  /** «Бот для клиентов», the AI is paid for there. */
  clientBot(brandId: string): string {
    return new URL(`/app/brands/${brandId}/client-bot`, this.domain).toString();
  }

  /** The page a payment is made from. */
  ofPayment({
    brandId,
    purpose,
  }: Pick<SubscriptionPayment, 'brandId' | 'purpose'>): string {
    return purpose === SubscriptionPaymentPurpose.AI_CLIENT_BOOKING
      ? this.clientBot(brandId)
      : this.billing(brandId);
  }

  /** Where a provider sends the payer back; the page checks the payment itself. */
  afterPayment(
    payment: Pick<SubscriptionPayment, 'id' | 'brandId' | 'purpose'>,
  ): string {
    const url = new URL(this.ofPayment(payment));
    url.searchParams.set('payment', payment.id);
    return url.toString();
  }

  /** After `#`: the token never reaches a server in an address. */
  payPage(token: string): string {
    return new URL(`/pay#${token}`, this.domain).toString();
  }

  /** A provider brings the payer back here; the page keeps the token itself. */
  afterPayPage(): string {
    return new URL('/pay?returned=1', this.domain).toString();
  }

  adminSettings(): string {
    return new URL('/admin/settings', this.domain).toString();
  }

  adminSubscription(brandId: string): string {
    return new URL(
      `/admin/businesses/${brandId}?tab=subscription`,
      this.domain,
    ).toString();
  }

  adminPayment(payment: Pick<SubscriptionPayment, 'number'>): string {
    const url = new URL('/admin/payments', this.domain);
    url.searchParams.set('search', PaymentReference.format(payment.number));
    return url.toString();
  }
}
