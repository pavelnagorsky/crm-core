import {
  BillingPeriod,
  PaymentSource,
  Prisma,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { pendingPayment } from '../testing/payment.fixtures.js';
import { isSamePurchase } from './same-purchase.rules.js';

describe('isSamePurchase', () => {
  const open = pendingPayment({
    source: PaymentSource.ONLINE,
    providerCode: 'one',
    providerAccount: 'shop',
    addonPeriodIds: ['m1', 'm2'],
  });
  const wanted = {
    purpose: open.purpose,
    planId: open.planId,
    billingPeriod: open.billingPeriod,
    addonKind: open.addonKind,
    addonDialogs: open.addonDialogs,
    currency: open.currency,
    source: open.source,
    providerCode: open.providerCode,
    providerAccount: open.providerAccount,
    createdById: open.createdById,
    amount: new Prisma.Decimal(open.amount.toFixed(2)),
    addonPeriodIds: ['m1', 'm2'],
  };

  it('the same thing asked for again', () => {
    expect(isSamePurchase(open, wanted as never)).toBe(true);
  });

  it.each([
    ['another amount', { amount: open.amount.plus('0.01') }],
    ['another period', { billingPeriod: BillingPeriod.YEAR }],
    ['another way to pay', { source: PaymentSource.MANUAL }],
    ['another shop of the provider', { providerAccount: 'previous' }],
    ['another person', { createdById: 'somebody' }],
    ['another service', { purpose: SubscriptionPaymentPurpose.OTHER }],
    ['other months of the AI', { addonPeriodIds: ['m1'] }],
  ])('not the same: %s', (_, differs) => {
    expect(isSamePurchase(open, { ...wanted, ...differs } as never)).toBe(
      false,
    );
  });
});
