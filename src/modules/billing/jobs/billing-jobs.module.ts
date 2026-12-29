import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingDocumentsModule } from '../documents/billing-documents.module.js';
import { BillingRenewalsModule } from '../renewals/billing-renewals.module.js';
import { RenewalsCron } from './services/renewals.cron.js';
import { AiNoticesCron } from './services/ai-notices.cron.js';
import { PaymentDocumentsCron } from './services/payment-documents.cron.js';
import { PaymentReconcileCron } from './services/payment-reconcile.cron.js';
import { SubscriptionNoticesCron } from './services/subscription-notices.cron.js';
import { SubscriptionPaymentsCron } from './services/subscription-payments.cron.js';

@Module({
  imports: [BillingCoreModule, BillingDocumentsModule, BillingRenewalsModule],
  providers: [
    SubscriptionNoticesCron,
    AiNoticesCron,
    SubscriptionPaymentsCron,
    PaymentReconcileCron,
    PaymentDocumentsCron,
    RenewalsCron,
  ],
})
export class BillingJobsModule {}
