import {
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { SubscriptionPaymentOrderBy } from '../enums/subscription-payment-order-by.enum.js';
import { minsk } from '../testing/subscription.fixtures.js';
import { paymentOrder, paymentWhere } from './payment-filter.rules.js';

describe('paymentWhere', () => {
  it('a paid payment is in the period of its money, any other in the one of its creation', () => {
    const [from, to] = [minsk('2026-12-01'), minsk('2027-01-01')];
    const period = { gte: from, lt: to };
    expect(paymentWhere({ from, to }).AND).toEqual([
      {
        OR: [
          { status: SubscriptionPaymentStatus.PAID, paidAt: period },
          {
            status: { not: SubscriptionPaymentStatus.PAID },
            createdAt: period,
          },
        ],
      },
    ]);
  });

  it('the search adds to the other filters', () => {
    const where = paymentWhere({
      status: [SubscriptionPaymentStatus.PENDING],
      purpose: [SubscriptionPaymentPurpose.PLAN],
      search: { number: null, brandIds: ['brand-1'] },
    });
    expect(where).toMatchObject({
      status: { in: [SubscriptionPaymentStatus.PENDING] },
      purpose: { in: [SubscriptionPaymentPurpose.PLAN] },
      AND: [{ OR: [{ brandId: { in: ['brand-1'] } }] }],
    });
  });
});

describe('paymentOrder', () => {
  it('unpaid ones are last by the date of the payment', () => {
    const [first] = paymentOrder({
      orderBy: SubscriptionPaymentOrderBy.PAID_AT,
      orderDirection: OrderDirection.ASC,
    });
    expect(first).toEqual({ paidAt: { sort: 'asc', nulls: 'last' } });
  });
});
