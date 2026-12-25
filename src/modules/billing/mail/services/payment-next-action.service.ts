import { Injectable } from '@nestjs/common';
import { SubscriptionPayment } from '@prisma/client';
import { PaymentNextAction } from '../../interfaces/payment-next-action.type.js';
import { BillingLinkService } from './billing-link.service.js';
import { PaymentProviderRegistry } from '../../payments/payment-provider.registry.js';

/** What the owner does next with a payment: wait for a manager, follow a redirect, nothing. */
@Injectable()
export class PaymentNextActionService {
  constructor(
    private readonly providers: PaymentProviderRegistry,
    private readonly links: BillingLinkService,
  ) {}

  forPayment(payment: SubscriptionPayment): Promise<PaymentNextAction> {
    return this.providers.nextAction(payment, {
      returnUrl: this.links.billing(payment.brandId),
    });
  }
}
