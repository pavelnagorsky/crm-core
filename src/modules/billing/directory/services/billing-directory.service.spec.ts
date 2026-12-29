import {
  AiFeature,
  BillingPeriod,
  BillingPlanPricingMode,
  Prisma,
  SubscriptionEventType,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { SubscriptionAccessService } from '../../subscriptions/services/subscription-access.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionMoneyService } from '../../subscriptions/services/subscription-money.service.js';
import { SubscriptionNoticeService } from '../../subscriptions/services/subscription-notice.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import {
  NOW,
  plan,
  SETTINGS,
  subscription,
} from '../../testing/admin-billing.fixtures.js';
import { AI_PACKS } from '../../testing/ai-addon.fixtures.js';
import { minsk, payment } from '../../testing/subscription.fixtures.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';
import { BillingDirectoryService } from './billing-directory.service.js';

const NETWORK = plan({
  id: 'network',
  pricingMode: BillingPlanPricingMode.CUSTOM,
});
const PAID_TILL = new Date('2026-07-01T00:00:00Z');

/** The real services over a client that counts its queries. `paid` are the brands that paid for the plan with money. */
function setup(
  rows: ReturnType<typeof subscription>[],
  { paid = [] as string[], tables = {} as Record<string, unknown[]> } = {},
) {
  let queries = 0;
  const data: Record<string, unknown[]> = {
    subscription: rows,
    subscriptionEvent: paid.map((brandId) => ({
      brandId,
      type: SubscriptionEventType.PAYMENT_APPLIED,
      payload: {
        purpose: SubscriptionPaymentPurpose.PLAN,
        periodEnd: PAID_TILL.toISOString(),
      },
      createdAt: new Date('2026-06-01T00:00:00Z'),
    })),
    aiPack: AI_PACKS,
    ...tables,
  };
  const wheres: Record<string, unknown> = {};
  const db = new Proxy(
    {},
    {
      get: (_, table: string) => {
        if (table === 'constructor') return Object;
        const read = async (args?: { where?: unknown }) => {
          queries += 1;
          wheres[table] = args?.where;
          return data[table] ?? [];
        };
        return { findMany: read, groupBy: read };
      },
    },
  ) as never;
  const counted =
    <T>(value: T) =>
    async () => {
      queries += 1;
      return value;
    };
  const settings = { get: async () => SETTINGS } as never;
  const plans = { findAllCached: async () => [plan()] } as never;
  const subscriptions = new SubscriptionService(testDb(db), {} as never);
  const payments = new SubscriptionPaymentService(testDb(db));
  const events = new SubscriptionEventService(testDb(db));
  const access = new SubscriptionAccessService(
    {} as never,
    settings,
    plans,
    subscriptions,
    payments,
  );
  const usage = {
    usageByBrands: counted(
      new Map(rows.map(({ brandId }) => [brandId, { staff: 3, locations: 1 }])),
    ),
  } as never;
  const addons = new AiAddonService(
    testDb(db),
    subscriptions,
    events,
    settings,
  );
  const service = new BillingDirectoryService(
    subscriptions,
    new SubscriptionMoneyService(events),
    payments,
    new SubscriptionAssessmentService(access, usage),
    settings,
    plans,
    addons,
    new AiPackService(testDb(db), addons),
    new SubscriptionNoticeService(testDb(db), {} as never),
  );
  return { service, wheres, queries: () => queries };
}

const brands = (count: number) =>
  Array.from({ length: count }, (_, i) => subscription(`b${i}`));

describe('BillingDirectoryService', () => {
  it('the number of queries is the same for 5 and for 50 businesses', async () => {
    const count = async (size: number) => {
      const rows = brands(size);
      const ids = rows.map(({ brandId }) => brandId);
      const ctx = setup(rows, { paid: ids });
      const counts: number[] = [];
      for (const call of [
        () => ctx.service.stateByBrands(ids, NOW),
        () => ctx.service.money(NOW, PAID_TILL, [], NOW),
        () => ctx.service.expiring(30, NOW),
        () => ctx.service.payingBrandIds(NOW),
      ]) {
        const before = ctx.queries();
        await call();
        counts.push(ctx.queries() - before);
      }
      return counts;
    };
    const five = await count(5);
    expect(five.every((queries) => queries > 0)).toBe(true);
    expect(await count(50)).toEqual(five);
  });

  it('stateByBrands: a payer, gifted days and a request, each with its own', async () => {
    const { service } = setup(
      [
        subscription('payer'),
        subscription('gifted', { customPlanRequestedAt: NOW }),
      ],
      {
        paid: ['payer'],
        tables: {
          subscriptionPayment: [
            payment({ brandId: 'gifted', detailsSentAt: NOW }),
          ],
        },
      },
    );
    const states = await service.stateByBrands(['payer', 'gifted', 'x'], NOW);
    expect([...states.keys()]).toEqual(['payer', 'gifted']);
    expect(states.get('payer')).toMatchObject({
      state: 'ACTIVE',
      plan: { code: 'solo' },
      moneyPaidUntil: PAID_TILL,
      isPaying: true,
      isOnGiftedDays: false,
      pendingPayments: [],
      usage: { staff: 3, locations: 1 },
      overLimit: true,
    });
    expect(states.get('gifted')).toMatchObject({
      moneyPaidUntil: null,
      isPaying: false,
      isOnGiftedDays: true,
      customPlanRequestedAt: NOW,
      pendingPayments: [{ displayNumber: 'KL-000012', detailsSentAt: NOW }],
    });
    expect((await service.stateByBrands([], NOW)).size).toBe(0);
  });

  it('money: regular income of the payers only, the AI apart', async () => {
    const { service, wheres } = setup(
      [
        subscription('month'),
        subscription('own', {
          planId: NETWORK.id,
          plan: NETWORK,
          billingPeriod: BillingPeriod.YEAR,
          customCurrency: 'KZT',
          customYearlyPrice: new Prisma.Decimal('120000'),
        }),
        subscription('gifted'),
      ],
      {
        paid: ['month', 'own'],
        tables: {
          subscriptionPayment: [
            {
              currency: 'BYN',
              purpose: SubscriptionPaymentPurpose.PLAN,
              _sum: { amount: new Prisma.Decimal('54') },
              _count: { _all: 2 },
            },
          ],
          aiAddonPeriod: [
            {
              brandId: 'gifted',
              feature: AiFeature.CLIENT_BOOKING,
              dialogs: 150,
              payment: {
                billingPeriod: BillingPeriod.MONTH,
                currency: 'BYN',
                amount: new Prisma.Decimal('29'),
              },
            },
          ],
        },
      },
    );
    const money = await service.money(NOW, PAID_TILL, ['test'], NOW);
    const text = (items: { currency: string; amount: Prisma.Decimal }[]) =>
      items.map(({ currency, amount }) => `${amount.toFixed(2)} ${currency}`);
    expect(text(money.received)).toEqual(['54.00 BYN']);
    expect(text(money.planIncome)).toEqual(['25.00 BYN', '10000.00 KZT']);
    expect(text(money.aiIncome)).toEqual(['29.00 BYN']);
    expect(money.payingCount).toBe(2);
    expect(wheres.subscription).toMatchObject({ brandId: { notIn: ['test'] } });
    expect(wheres.subscriptionPayment).toMatchObject({
      paidAt: { gte: NOW, lt: PAID_TILL },
      brandId: { notIn: ['test'] },
    });
  });

  it('expiring: the soonest first, the money is expected from payers, the 30th day is inside', async () => {
    const at = new Date('2026-06-01T09:00:00Z');
    const { service, wheres } = setup(
      [
        subscription('payer'),
        subscription('trial', { accessEndsAt: minsk('2026-06-20') }),
      ],
      { paid: ['payer'] },
    );
    const list = await service.expiring(30, at);
    expect(
      list.map(({ brandId, expected }) => [
        brandId,
        expected?.amount.toFixed(2),
      ]),
    ).toEqual([
      ['trial', undefined],
      ['payer', '25.00'],
    ]);
    expect(wheres.subscription).toMatchObject({
      accessEndsAt: { gt: at, lte: minsk('2026-07-01') },
    });
  });

  it('findPaymentsByNumber: a whole number only; other text asks nothing', async () => {
    const { service, wheres, queries } = setup([], {
      tables: { subscriptionPayment: [payment()] },
    });
    expect(await service.findPaymentsByNumber('Локон 12', 3)).toEqual([]);
    expect(queries()).toBe(0);
    expect(await service.findPaymentsByNumber(' kl-000012', 3)).toMatchObject([
      { id: 'pay-1', displayNumber: 'KL-000012', brandId: 'brand-1' },
    ]);
    expect(wheres.subscriptionPayment).toEqual({ number: 12 });
  });
});
