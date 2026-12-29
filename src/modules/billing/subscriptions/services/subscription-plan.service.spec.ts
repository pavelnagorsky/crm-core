import { BillingPlanPricingMode, Prisma } from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import {
  BILLING_SETTINGS,
  minsk,
  NO_PRICES,
  PRO,
  START,
  subscription,
  SubscriptionClientMock,
  subscriptionClients,
  withoutPrices,
} from '../../testing/subscription.fixtures.js';
import { PaidPeriodService } from './paid-period.service.js';
import { SubscriptionEventService } from './subscription-event.service.js';
import { SubscriptionPlanService } from './subscription-plan.service.js';

describe('SubscriptionPlanService', () => {
  const settings = { read: vi.fn() };
  const plans = { findAllCached: vi.fn() };
  const publisher = { publish: vi.fn() };
  let tx: SubscriptionClientMock;
  let service: SubscriptionPlanService;

  beforeEach(() => {
    vi.clearAllMocks();
    const clients = subscriptionClients();
    tx = clients.tx;
    settings.read.mockResolvedValue({ ...BILLING_SETTINGS });
    plans.findAllCached.mockResolvedValue([START, PRO, NO_PRICES]);
    service = new SubscriptionPlanService(
      new SubscriptionEventService(clients.db as never),
      settings as never,
      plans as never,
      new PaidPeriodService(settings as never, plans as never),
      publisher as never,
    );
  });

  describe('changePlan', () => {
    it('changePlan without a paid remainder is SUBSCRIPTION_NO_PAID_PERIOD', async () => {
      await expect(
        service.changePlan(
          subscription({ planId: START.id, plan: withoutPrices(START) }),
          withoutPrices(PRO),
          BillingActors.owner('owner-1'),
          tx as never,
          minsk('2026-11-20'),
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SUBSCRIPTION_NO_PAID_PERIOD.code,
      });
    });
  });

  describe('assignPlan', () => {
    const NETWORK = {
      ...withoutPrices(PRO),
      id: 'network',
      code: 'network',
      pricingMode: BillingPlanPricingMode.CUSTOM,
    };
    const requested = subscription({
      customPlanRequestedAt: minsk('2026-11-10'),
      customPlanRequestComment: '12 мастеров',
    });
    const input = {
      convertRemaining: false,
      reason: 'contract',
    };

    it.each([
      ['the first price of «Сеть»', requested, '1200', 1],
      [
        'the same price again',
        subscription({
          planId: 'network',
          customCurrency: 'BYN',
          customMonthlyPrice: new Prisma.Decimal('1200'),
        }),
        '1200',
        0,
      ],
      [
        'another price',
        subscription({
          planId: 'network',
          customCurrency: 'BYN',
          customMonthlyPrice: new Prisma.Decimal('1000'),
        }),
        '1200',
        1,
      ],
      ['no price yet', requested, null, 0],
    ])('%s: the owners are told %#', async (_, current, price, times) => {
      await service.assignPlan(
        current,
        {
          ...input,
          plan: NETWORK,
          billingPeriod: 'MONTH',
          customCurrency: 'BYN',
          customMonthlyPrice: price ? new Prisma.Decimal(price) : null,
        },
        BillingActors.admin('admin-1'),
        tx as never,
        minsk('2026-11-20'),
      );
      expect(publisher.publish).toHaveBeenCalledTimes(times);
    });

    it('a CUSTOM plan closes the open «Сеть» request in the same write', async () => {
      await service.assignPlan(
        requested,
        {
          ...input,
          plan: NETWORK,
          customCurrency: 'BYN',
          customYearlyPrice: new Prisma.Decimal('1200'),
        },
        BillingActors.admin('admin-1'),
        tx as never,
        minsk('2026-11-20'),
      );

      expect(tx.subscription.update).toHaveBeenCalledTimes(1);
      expect(tx.subscription.update.mock.calls[0][0].data).toMatchObject({
        planId: 'network',
        customPlanRequestedAt: null,
        customPlanRequestComment: null,
      });
    });

    it('own prices without a currency are in the currency of the country', async () => {
      await service.assignPlan(
        requested,
        {
          ...input,
          plan: NETWORK,
          customCurrency: null,
          customMonthlyPrice: new Prisma.Decimal('120'),
        },
        BillingActors.admin('admin-1'),
        tx as never,
        minsk('2026-11-20'),
      );
      expect(tx.subscription.update.mock.calls[0][0].data).toMatchObject({
        customCurrency: 'BYN',
      });
    });

    it('a standard plan keeps the request open', async () => {
      await service.assignPlan(
        requested,
        { ...input, plan: withoutPrices(PRO) },
        BillingActors.admin('admin-1'),
        tx as never,
        minsk('2026-11-20'),
      );

      expect(tx.subscription.update.mock.calls[0][0].data).not.toHaveProperty(
        'customPlanRequestedAt',
      );
    });
  });
});
