import { Module } from '@nestjs/common';
import { AccessModule } from '../../access/access.module.js';
import { BrandModule } from '../../brand/brand.module.js';
import { NotificationsModule } from '../../notifications/notifications.module.js';
import { UserModule } from '../../user/user.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { BillingLinkService } from './services/billing-link.service.js';
import { BillingMailSender } from './services/billing-mail-sender.service.js';
import { CustomPlanMailService } from './services/custom-plan-mail.service.js';
import { OnlineMoneyMailService } from './services/online-money-mail.service.js';
import { PaymentMailService } from './services/payment-mail.service.js';
import { PaymentNextActionService } from './services/payment-next-action.service.js';
import { SubscriptionNoticeMailService } from './services/subscription-notice-mail.service.js';
import { BillingMailSubscriber } from './subscribers/billing-mail.subscriber.js';

/**
 * Platform billing emails and links. The emails go out as a subscriber of the billing domain
 * events (notice due, payment requested, payment received).
 */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    AccessModule,
    UserModule,
    BrandModule,
    NotificationsModule,
  ],
  providers: [
    BillingLinkService,
    BillingMailSender,
    PaymentNextActionService,
    PaymentMailService,
    OnlineMoneyMailService,
    CustomPlanMailService,
    SubscriptionNoticeMailService,
    BillingMailSubscriber,
  ],
  exports: [BillingLinkService, BillingMailSender, PaymentNextActionService],
})
export class BillingMailModule {}
