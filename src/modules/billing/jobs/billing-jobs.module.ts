import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing-core.module.js';
import { AiNoticesCron } from './services/ai-notices.cron.js';
import { PaymentReconcileCron } from './services/payment-reconcile.cron.js';
import { SubscriptionNoticesCron } from './services/subscription-notices.cron.js';
import { SubscriptionPaymentsCron } from './services/subscription-payments.cron.js';

@Module({
  imports: [BillingCoreModule],
  providers: [
    SubscriptionNoticesCron,
    AiNoticesCron,
    SubscriptionPaymentsCron,
    PaymentReconcileCron,
  ],
})
export class BillingJobsModule {}
