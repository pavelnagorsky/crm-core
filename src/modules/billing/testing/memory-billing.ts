import { BillingPeriod, Prisma, Subscription } from '@prisma/client';
import { vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AiAddonService } from '../addons/services/ai-addon.service.js';
import { BillingActors } from '../constants/billing-actors.js';
import { ComplimentaryPaymentProvider } from '../payments/complimentary/complimentary-payment.provider.js';
import { OfflinePaymentProvider } from '../payments/offline/offline-payment.provider.js';
import { PaymentProviderRegistry } from '../payments/payment-provider.registry.js';
import { AiPaymentApplicationService } from '../payments/services/ai-payment-application.service.js';
import { ManualPaymentService } from '../payments/services/manual-payment.service.js';
import { PaymentApplicationService } from '../payments/services/payment-application.service.js';
import { PaymentConfirmationService } from '../payments/services/payment-confirmation.service.js';
import { PaymentPreviewService } from '../payments/services/payment-preview.service.js';
import { PaymentRequestService } from '../payments/services/payment-request.service.js';
import { SubscriptionPaymentService } from '../payments/services/subscription-payment.service.js';
import { SubscriptionProlongService } from '../payments/services/subscription-prolong.service.js';
import { SubscriptionEventService } from '../subscriptions/services/subscription-event.service.js';
import { SubscriptionMoneyService } from '../subscriptions/services/subscription-money.service.js';
import { SubscriptionPeriodService } from '../subscriptions/services/subscription-period.service.js';
import { SubscriptionPlanService } from '../subscriptions/services/subscription-plan.service.js';
import { SubscriptionTermsService } from '../subscriptions/services/subscription-terms.service.js';
import { SubscriptionService } from '../subscriptions/services/subscription.service.js';
import { memoryBillingDb } from './memory-billing-db.js';
import { billingSettings } from './owner-billing.fixtures.js';
import { PRO, START, withoutPrices } from './subscription.fixtures.js';

/** The real services of the payments over a database in memory, with the plans START and PRO. */
export function memoryBilling(subscription: Subscription, now: Date) {
  const clock = { now };
  const store = memoryBillingDb(
    subscription,
    clock,
    [START, PRO].map(withoutPrices),
  );
  const db = store.db as never;
  const settings = {
    read: async () => billingSettings(),
    get: async () => billingSettings(),
  } as never;
  const plans = { findAllCached: async () => [START, PRO] } as never;
  const publisher = { publish: vi.fn() };
  const registry = new PaymentProviderRegistry([
    new OfflinePaymentProvider(),
    new ComplimentaryPaymentProvider(),
  ]);
  const subscriptions = new SubscriptionService(testDb(db), {
    invalidate: vi.fn(),
  } as never);
  const payments = new SubscriptionPaymentService(testDb(db));
  const events = new SubscriptionEventService(testDb(db));
  const periods = new SubscriptionPeriodService(
    events,
    settings,
    plans,
    testDb(db),
  );
  const requests = new PaymentRequestService(
    testDb(db),
    payments,
    subscriptions,
    events,
    periods,
    settings,
    registry,
    publisher as never,
  );
  const application = new PaymentApplicationService(
    periods,
    requests,
    publisher as never,
  );
  const aiApplication = new AiPaymentApplicationService(
    new AiAddonService(testDb(db), subscriptions, events, settings),
    requests,
    events,
    publisher as never,
    testDb(db),
  );
  const confirmation = new PaymentConfirmationService(
    testDb(db),
    payments,
    subscriptions,
    events,
    application,
    registry,
    aiApplication,
  );
  const request = () =>
    subscriptions.withLock(subscription.brandId, (locked) =>
      requests.create(
        locked,
        {
          plan: withoutPrices(START),
          billingPeriod: BillingPeriod.MONTH,
          price: {
            countryCode: 'BY',
            currency: 'BYN',
            amount: new Prisma.Decimal('29'),
          },
          comment: null,
          actor: BillingActors.owner('owner-1'),
        },
        clock.now,
      ),
    );
  return {
    clock,
    store,
    publisher,
    subscriptions,
    payments,
    requests,
    confirmation,
    /** The owner asks to pay for a month of START. */
    request,
    plans: new SubscriptionPlanService(events, settings, plans, testDb(db)),
    money: new SubscriptionMoneyService(events),
    manual: new ManualPaymentService(
      subscriptions,
      application,
      settings,
      plans,
      aiApplication,
      payments,
      testDb(db),
    ),
    previews: new PaymentPreviewService(
      payments,
      subscriptions,
      periods,
      aiApplication,
      confirmation,
    ),
    prolongs: new SubscriptionProlongService(
      testDb(db),
      subscriptions,
      new SubscriptionTermsService(
        testDb(db),
        subscriptions,
        events,
        publisher as never,
      ),
      periods,
      application,
      settings,
      plans,
    ),
    current: () => store.subscriptions.get(subscription.brandId)!,
  };
}
