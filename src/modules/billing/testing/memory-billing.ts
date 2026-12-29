import { BillingPeriod, Prisma, Subscription } from '@prisma/client';
import { vi } from 'vitest';
import { AiAddonService } from '../addons/services/ai-addon.service.js';
import { AiPackService } from '../addons/services/ai-pack.service.js';
import { BillingActors } from '../constants/billing-actors.js';
import { AiPaymentApplicationService } from '../payments/services/ai-payment-application.service.js';
import { ManualPaymentService } from '../payments/services/manual-payment.service.js';
import { PaymentApplicationService } from '../payments/services/payment-application.service.js';
import { PaymentCompletionService } from '../payments/services/payment-completion.service.js';
import { PaymentConfirmationService } from '../payments/services/payment-confirmation.service.js';
import { PaymentPreviewService } from '../payments/services/payment-preview.service.js';
import { PaymentRequestService } from '../payments/services/payment-request.service.js';
import { SubscriptionPaymentService } from '../payments/services/subscription-payment.service.js';
import { SubscriptionProlongService } from '../payments/services/subscription-prolong.service.js';
import { PaidPeriodService } from '../subscriptions/services/paid-period.service.js';
import { SubscriptionEventService } from '../subscriptions/services/subscription-event.service.js';
import { SubscriptionMoneyService } from '../subscriptions/services/subscription-money.service.js';
import { SubscriptionPeriodService } from '../subscriptions/services/subscription-period.service.js';
import { SubscriptionPlanService } from '../subscriptions/services/subscription-plan.service.js';
import { SubscriptionTermsService } from '../subscriptions/services/subscription-terms.service.js';
import { SubscriptionService } from '../subscriptions/services/subscription.service.js';
import { memoryBillingDb } from './memory-billing-db.js';
import {
  noLinks,
  noOperations,
  noRenewals,
  nothingOnline,
} from './online.stubs.js';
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
  const plans = {
    findAll: async () => [START, PRO],
    findAllCached: async () => [START, PRO],
  } as never;
  const publisher = { publish: vi.fn() };
  const subscriptions = new SubscriptionService(db, {
    invalidate: vi.fn(),
  } as never);
  const payments = new SubscriptionPaymentService(db);
  const events = new SubscriptionEventService(db);
  const paid = new PaidPeriodService(settings, plans);
  const periods = new SubscriptionPeriodService(events, settings, plans, paid);
  const addons = new AiAddonService(db, subscriptions, events, settings);
  const requests = new PaymentRequestService(
    db,
    payments,
    subscriptions,
    events,
    periods,
    settings,
    publisher as never,
    noOperations(),
    noLinks(),
    noRenewals(),
  );
  const application = new PaymentApplicationService(
    periods,
    requests,
    publisher as never,
  );
  const aiApplication = new AiPaymentApplicationService(
    addons,
    new AiPackService(db, addons),
    requests,
    events,
    publisher as never,
  );
  const confirmation = new PaymentConfirmationService(
    payments,
    subscriptions,
    new PaymentCompletionService(
      application,
      aiApplication,
      requests,
      events,
      publisher as never,
    ),
    nothingOnline(),
    noOperations(),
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
          provider: null,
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
    plans: new SubscriptionPlanService(
      events,
      settings,
      plans,
      paid,
      publisher as never,
    ),
    money: new SubscriptionMoneyService(events),
    manual: new ManualPaymentService(
      subscriptions,
      application,
      settings,
      plans,
      aiApplication,
      payments,
      nothingOnline(),
      noOperations(),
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
