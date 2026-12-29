import { Module } from '@nestjs/common';
import { ExportModule } from '../../../shared/export/export.module.js';
import { I18nModule } from '../../../shared/i18n/i18n.module.js';
import { AccessModule } from '../../access/access.module.js';
import { BrandDirectoryModule } from '../../brand/directory/brand-directory.module.js';
import { BrandModule } from '../../brand/brand.module.js';
import { LocationDirectoryModule } from '../../location/directory/location-directory.module.js';
import { LocationModule } from '../../location/location.module.js';
import { UserDirectoryModule } from '../../user/directory/user-directory.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingDocumentsModule } from '../documents/billing-documents.module.js';
import { BillingMailModule } from '../mail/billing-mail.module.js';
import { BillingRenewalsModule } from '../renewals/billing-renewals.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { AdminAiPacksController } from './controllers/admin-ai-packs.controller.js';
import { AdminBillingPlansController } from './controllers/admin-billing-plans.controller.js';
import { AdminBillingSettingsController } from './controllers/admin-billing-settings.controller.js';
import { AdminPaymentDocumentsController } from './controllers/admin-payment-documents.controller.js';
import { AdminPaymentMoneyController } from './controllers/admin-payment-money.controller.js';
import { AdminSubscriptionPaymentsController } from './controllers/admin-subscription-payments.controller.js';
import { AdminSubscriptionsController } from './controllers/admin-subscriptions.controller.js';
import { AdminBillingPlansService } from './services/admin-billing-plans.service.js';
import { AdminPaymentMoneyService } from './services/admin-payment-money.service.js';
import { AdminSubscriptionAssessor } from './services/admin-subscription-assessor.service.js';
import { AdminSubscriptionBillingService } from './services/admin-subscription-billing.service.js';
import { AdminSubscriptionFilter } from './services/admin-subscription-filter.service.js';
import { AdminSubscriptionLifecycleService } from './services/admin-subscription-lifecycle.service.js';
import { AdminSubscriptionPaymentsService } from './services/admin-subscription-payments.service.js';
import { AdminSubscriptionsQueryService } from './services/admin-subscriptions-query.service.js';
import { BrandsWithoutSubscriptionService } from './services/brands-without-subscription.service.js';
import { EnforcementPreviewService } from './services/enforcement-preview.service.js';
import { PaymentsExportService } from './services/payments-export.service.js';

/** Platform admin side of billing (plan section 8.3). */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    BillingRenewalsModule,
    BillingMailModule,
    BillingDocumentsModule,
    BrandModule,
    BrandDirectoryModule,
    AccessModule,
    UserDirectoryModule,
    LocationModule,
    LocationDirectoryModule,
    ExportModule,
    I18nModule,
  ],
  controllers: [
    AdminAiPacksController,
    AdminBillingPlansController,
    AdminBillingSettingsController,
    AdminSubscriptionsController,
    AdminSubscriptionPaymentsController,
    AdminPaymentMoneyController,
    AdminPaymentDocumentsController,
  ],
  providers: [
    AdminBillingPlansService,
    AdminSubscriptionFilter,
    AdminSubscriptionAssessor,
    AdminSubscriptionsQueryService,
    AdminSubscriptionLifecycleService,
    AdminSubscriptionBillingService,
    AdminSubscriptionPaymentsService,
    AdminPaymentMoneyService,
    BrandsWithoutSubscriptionService,
    EnforcementPreviewService,
    PaymentsExportService,
  ],
})
export class BillingAdminModule {}
