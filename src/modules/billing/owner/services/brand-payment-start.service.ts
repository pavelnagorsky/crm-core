import { Injectable } from '@nestjs/common';
import { PaymentSource, SubscriptionPayment } from '@prisma/client';
import { UserService } from '../../../user/services/user.service.js';
import { PaymentWay } from '../../enums/payment-way.enum.js';
import { PaymentWithNextAction } from '../../interfaces/payment-with-next-action.interface.js';
import { BillingLinkService } from '../../mail/services/billing-link.service.js';
import { PaymentNextActionService } from '../../payments/services/payment-next-action.service.js';
import { OnlinePaymentProvider } from '../../payments/online/interfaces/online-payment-provider.interface.js';
import { OnlineSale } from '../../payments/online/interfaces/online-sale.interface.js';
import { OnlineProviders } from '../../payments/online/services/online-providers.service.js';
import { PaymentPageService } from '../../payments/online/services/payment-page.service.js';

/** What paying for the plan and for the AI have in common: who takes the money and where the owner goes next. */
@Injectable()
export class BrandPaymentStartService {
  constructor(
    private readonly providers: OnlineProviders,
    private readonly pages: PaymentPageService,
    private readonly users: UserService,
    private readonly links: BillingLinkService,
    private readonly nextActions: PaymentNextActionService,
  ) {}

  canPayOnline(sale: OnlineSale): boolean {
    return this.providers.forSale(sale) !== null;
  }

  /** Null: a manager takes it from here. */
  provider(way: PaymentWay, sale: OnlineSale): OnlinePaymentProvider | null {
    return way === PaymentWay.ONLINE
      ? this.providers.forSaleOrThrow(sale)
      : null;
  }

  /** The payment is stored; an online one still needs its page. */
  async start(
    payment: SubscriptionPayment,
    userId: string,
  ): Promise<PaymentWithNextAction> {
    if (payment.source === PaymentSource.ONLINE) {
      const { email } = await this.users.findById(userId);
      await this.pages.open(payment, {
        returnUrl: this.links.afterPayment(payment),
        payerEmail: email,
      });
    }
    return { payment, nextAction: await this.nextActions.forPayment(payment) };
  }
}
