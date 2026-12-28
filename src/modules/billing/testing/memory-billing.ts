import { BillingPeriod, Prisma, Subscription } from '@prisma/client';
import { vi } from 'vitest';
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
  const subscriptions = new SubscriptionService(db, {
    invalidate: vi.fn(),
  } as never);
  const payments = new SubscriptionPaymentService(db);
  const events = new SubscriptionEventService(db);
  const periods = new SubscriptionPeriodService(events, settings, plans);
  const requests = new PaymentRequestService(
    db,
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
    new AiAddonService(db, subscriptions, events, settings),
    requests,
    events,
    publisher as never,
  );
  const confirmation = new PaymentConfirmationService(
    db,
    payments,
    subscriptions,
    events,
    application,
    registry,
    aiApplication,
  );
  const request = () =>
    subscriptions.withLock(subscription.brandId, (locked, tx) =>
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
        tx,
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
    plans: new SubscriptionPlanService(events, settings, plans),
    money: new SubscriptionMoneyService(events),
    manual: new ManualPaymentService(
      subscriptions,
      application,
      settings,
      plans,
      aiApplication,
      payments,
    ),
    previews: new PaymentPreviewService(
      store.db as never,
      payments,
      subscriptions,
      periods,
      aiApplication,
      confirmation,
    ),
    prolongs: new SubscriptionProlongService(
      db,
      subscriptions,
      new SubscriptionTermsService(
        db,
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
