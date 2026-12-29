import { Module } from '@nestjs/common';
import { ChargeSettlementService } from './payments/renewals/services/charge-settlement.service.js';
import { RenewalAttemptService } from './payments/renewals/services/renewal-attempt.service.js';
import { RenewalConsentService } from './payments/renewals/services/renewal-consent.service.js';
import { RenewalTermService } from './payments/renewals/services/renewal-term.service.js';
import { SavedCardCipher } from './payments/renewals/services/saved-card-cipher.service.js';
import { SavedCardService } from './payments/renewals/services/saved-card.service.js';
import { AccessModule } from '../access/access.module.js';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { AiAddonService } from './addons/services/ai-addon.service.js';
import { AiPackService } from './addons/services/ai-pack.service.js';
import { BillingFacade } from './billing.facade.js';
import { MoneyAcceptanceService } from './payments/online/services/money-acceptance.service.js';
import { OnlinePaymentCheckService } from './payments/online/services/online-payment-check.service.js';
import { PaymentPageService } from './payments/online/services/payment-page.service.js';
import { PreAuthorizationService } from './payments/online/services/pre-authorization.service.js';
import { ProviderOperationService } from './payments/online/services/provider-operation.service.js';
import { ProviderWebhookService } from './payments/online/services/provider-webhook.service.js';
import { ReceivedMoneyService } from './payments/online/services/received-money.service.js';
import { SettlementService } from './payments/online/services/settlement.service.js';
import { OnlineProvidersModule } from './payments/online/online-providers.module.js';
import { AiRefundService } from './payments/refunds/services/ai-refund.service.js';
import { OutsideRefundService } from './payments/refunds/services/outside-refund.service.js';
import { PaymentRefundService } from './payments/refunds/services/payment-refund.service.js';
import { PlanRefundService } from './payments/refunds/services/plan-refund.service.js';
import { RefundCompletionService } from './payments/refunds/services/refund-completion.service.js';
import { RefundDraftService } from './payments/refunds/services/refund-draft.service.js';
import { RefundLedgerService } from './payments/refunds/services/refund-ledger.service.js';
import { RefundProjectionService } from './payments/refunds/services/refund-projection.service.js';
import { RefundSettlementService } from './payments/refunds/services/refund-settlement.service.js';
import { PaymentCompletionService } from './payments/services/payment-completion.service.js';
import { AiPaymentApplicationService } from './payments/services/ai-payment-application.service.js';
import { ManualPaymentService } from './payments/services/manual-payment.service.js';
import { PaymentLinkService } from './payments/services/payment-link.service.js';
import { PaymentNextActionService } from './payments/services/payment-next-action.service.js';
import { PaymentPreviewService } from './payments/services/payment-preview.service.js';
import { SubscriptionProlongService } from './payments/services/subscription-prolong.service.js';
import { SubscriptionMoneyService } from './subscriptions/services/subscription-money.service.js';
import { PaymentApplicationService } from './payments/services/payment-application.service.js';
import { PaymentConfirmationService } from './payments/services/payment-confirmation.service.js';
import { PaymentRequestService } from './payments/services/payment-request.service.js';
import { SubscriptionPaymentService } from './payments/services/subscription-payment.service.js';
import { BillingPlanService } from './plans/services/billing-plan.service.js';
import { BillingSettingsService } from './settings/services/billing-settings.service.js';
import { PaidPeriodService } from './subscriptions/services/paid-period.service.js';
import { SubscriptionAccessService } from './subscriptions/services/subscription-access.service.js';
import { SubscriptionCustomPlanService } from './subscriptions/services/subscription-custom-plan.service.js';
import { SubscriptionEventService } from './subscriptions/services/subscription-event.service.js';
import { SubscriptionNoticeService } from './subscriptions/services/subscription-notice.service.js';
import { SubscriptionPeriodService } from './subscriptions/services/subscription-period.service.js';
import { SubscriptionPlanService } from './subscriptions/services/subscription-plan.service.js';
import { SubscriptionStartService } from './subscriptions/services/subscription-start.service.js';
import { SubscriptionTermsService } from './subscriptions/services/subscription-terms.service.js';
import { SubscriptionService } from './subscriptions/services/subscription.service.js';

/**
 * Billing data and rules: settings, plans, subscriptions, payments and the facade
 * for other domains. Not global: brands, staff, locations and bookings import it
 * explicitly (plan section 10.1). Period and application services stay internal.
 */
@Module({
  imports: [AccessModule, AppCacheModule, OnlineProvidersModule],
  providers: [
    BillingSettingsService,
    BillingPlanService,
    SubscriptionService,
    SubscriptionEventService,
    SubscriptionNoticeService,
    SubscriptionStartService,
    PaidPeriodService,
    SubscriptionPeriodService,
    SubscriptionPlanService,
    SubscriptionTermsService,
    SubscriptionCustomPlanService,
    SubscriptionAccessService,
    SubscriptionPaymentService,
    AiAddonService,
    AiPackService,
    PaymentApplicationService,
    AiPaymentApplicationService,
    PaymentRequestService,
    PaymentLinkService,
    PaymentCompletionService,
    PaymentConfirmationService,
    PaymentNextActionService,
    MoneyAcceptanceService,
    OnlinePaymentCheckService,
    PaymentPageService,
    PreAuthorizationService,
    ProviderOperationService,
    ProviderWebhookService,
    ReceivedMoneyService,
    SettlementService,
    AiRefundService,
    PaymentRefundService,
    PlanRefundService,
    RefundCompletionService,
    RefundDraftService,
    OutsideRefundService,
    RefundLedgerService,
    RefundProjectionService,
    RefundSettlementService,
    ChargeSettlementService,
    RenewalAttemptService,
    RenewalConsentService,
    RenewalTermService,
    SavedCardCipher,
    SavedCardService,
    ManualPaymentService,
    SubscriptionProlongService,
    PaymentPreviewService,
    SubscriptionMoneyService,
    BillingFacade,
  ],
  exports: [
    BillingFacade,
    OutsideRefundService,
    OnlineProvidersModule,
    OnlinePaymentCheckService,
    PaymentPageService,
    ChargeSettlementService,
    RenewalAttemptService,
    RenewalConsentService,
    SavedCardService,
    PaymentRefundService,
    RefundLedgerService,
    ProviderOperationService,
    ProviderWebhookService,
    ReceivedMoneyService,
    SettlementService,
    AiAddonService,
    AiPackService,
    BillingSettingsService,
    BillingPlanService,
    SubscriptionService,
    SubscriptionEventService,
    SubscriptionNoticeService,
    SubscriptionStartService,
    SubscriptionPlanService,
    SubscriptionTermsService,
    SubscriptionCustomPlanService,
    SubscriptionAccessService,
    SubscriptionPaymentService,
    PaymentRequestService,
    PaymentLinkService,
    PaymentConfirmationService,
    PaymentNextActionService,
    ManualPaymentService,
    SubscriptionProlongService,
    PaymentPreviewService,
    SubscriptionMoneyService,
  ],
})
export class BillingCoreModule {}
