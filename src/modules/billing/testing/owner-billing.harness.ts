import { BillingSettings } from '@prisma/client';
import { vi } from 'vitest';
import { SubscriptionWithPlan } from '../interfaces/subscription-with-plan.interface.js';
import { PaymentNextActionService } from '../payments/services/payment-next-action.service.js';
import { BrandPaymentStartService } from '../owner/services/brand-payment-start.service.js';
import { OnlineProviders } from '../payments/online/services/online-providers.service.js';
import { SubscriptionAccessService } from '../subscriptions/services/subscription-access.service.js';
import { SubscriptionService } from '../subscriptions/services/subscription.service.js';
import { PurchaseOfferService } from '../usage/services/purchase-offer.service.js';
import { BillingUsageService } from '../usage/services/billing-usage.service.js';
import { nothingOnline } from './online.stubs.js';
import {
  billingSettings,
  PLANS,
  subscription,
  TX,
} from './owner-billing.fixtures.js';

/**
 * Collaborators of the owner billing services: real access, usage, locking and
 * next-action logic over mocked settings, plans, staff/location counts and db.
 * `subscription: null` is a FREE brand; the default is an ACTIVE Solo subscription.
 */
export function ownerBillingHarness(
  options: {
    subscription?: SubscriptionWithPlan | null;
    settings?: BillingSettings;
    usage?: { staff: number; locations: number };
  } = {},
) {
  const settings = options.settings ?? billingSettings();
  const settingsService = {
    get: vi.fn().mockResolvedValue(settings),
    read: vi.fn().mockResolvedValue(settings),
  };
  const plans = {
    findAll: vi.fn().mockResolvedValue(PLANS),
    findAllCached: vi.fn().mockResolvedValue(PLANS),
  };
  const usageCounts = options.usage ?? { staff: 1, locations: 1 };
  const staff = {
    countActiveSeats: vi.fn().mockResolvedValue(usageCounts.staff),
  };
  const locations = {
    countActive: vi.fn().mockResolvedValue(usageCounts.locations),
  };
  const access = new SubscriptionAccessService(
    {} as never,
    settingsService as never,
    plans as never,
    {} as never,
    {} as never,
  );
  const usage = new BillingUsageService(
    staff as never,
    locations as never,
    access,
  );

  const db = {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(TX)),
  };
  const subscriptions = new SubscriptionService(db as never, {} as never);
  vi.spyOn(subscriptions, 'lock').mockResolvedValue(
    options.subscription === undefined ? subscription() : options.subscription,
  );
  vi.spyOn(subscriptions, 'invalidate').mockResolvedValue(undefined);

  const nextActions = new PaymentNextActionService({} as never);
  const starts = new BrandPaymentStartService(
    new OnlineProviders([]),
    {} as never,
    {} as never,
    {} as never,
    nextActions,
  );

  /** The real rules of a sale over these mocks. */
  const sales = (packs: unknown = {}, addons: unknown = {}) =>
    new PurchaseOfferService(
      settingsService as never,
      plans as never,
      access,
      usage,
      addons as never,
      packs as never,
    );

  return {
    sales,
    settings,
    settingsService,
    plans,
    access,
    usage,
    db,
    subscriptions,
    nextActions,
    starts,
    checks: nothingOnline(),
  };
}
