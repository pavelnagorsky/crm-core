import {
  BillingActorRole,
  BillingPeriod,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentsSummaryDto } from '../../dto/payments-summary.dto.js';
import { NOW, SOLO } from '../../testing/admin-billing.fixtures.js';
import { AdminSubscriptionPaymentsService } from './admin-subscription-payments.service.js';

function payment(
  overrides: Partial<SubscriptionPayment> = {},
): SubscriptionPayment {
  return {
    id: 'pay-1',
    number: 123,
    subscriptionId: 'sub-brand-1',
    brandId: 'brand-1',
    purpose: SubscriptionPaymentPurpose.PLAN,
    planId: SOLO.id,
    planName: 'Solo',
    billingPeriod: BillingPeriod.MONTH,
    countryCode: 'BY',
    addonKind: null,
    addonDialogs: null,
    addonPeriodIds: [],
    currency: 'BYN',
    amount: new Prisma.Decimal('25'),
    source: PaymentSource.MANUAL,
    providerCode: null,
    providerAccount: null,
    title: null,
    status: SubscriptionPaymentStatus.PENDING,
    method: null,
    reference: null,
    failureReason: null,
    ownerComment: null,
    expiresAt: null,
    paidAt: null,
    confirmedAt: null,
    periodStart: null,
    periodEnd: null,
    createdById: 'user-1',
    createdByRole: BillingActorRole.OWNER,
    confirmedById: null,
    adminNote: null,
    detailsSentAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function setup() {
  const payments = {
    findById: vi.fn(),
    search: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
    receivedTotals: vi.fn().mockResolvedValue([]),
    pendingTotals: vi.fn().mockResolvedValue([]),
  };
  const confirmation = { confirm: vi.fn() };
  const brands = {
    findMany: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, name: `Brand ${id}` })),
    ),
    search: vi.fn().mockResolvedValue(['brand-7']),
  };
  const service = new AdminSubscriptionPaymentsService(
    payments as never,
    confirmation as never,
    {} as never,
    {} as never,
    {} as never,
    brands as never,
  );
  return { service, payments, confirmation };
}

describe('AdminSubscriptionPaymentsService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('confirm', () => {
    const dto = {
      paidAt: '2026-06-14T10:00:00Z',
      method: SubscriptionPaymentMethod.ERIP,
      reference: 'ERIP-1',
    };

    function confirming(applied: boolean) {
      const ctx = setup();
      const current = payment({
        amount: new Prisma.Decimal('25'),
        currency: 'BYN',
      });
      const paid = { ...current, status: SubscriptionPaymentStatus.PAID };
      ctx.payments.findById.mockResolvedValue(current);
      ctx.confirmation.confirm.mockResolvedValue({ payment: paid, applied });
      return { ...ctx, paid };
    }

    it('confirms with the amount and currency of the request snapshot', async () => {
      const ctx = confirming(true);

      const result = await ctx.service.confirm('pay-1', dto, 'admin-1', NOW);

      const [id, input, now] = ctx.confirmation.confirm.mock.calls[0] as [
        string,
        {
          amount: Prisma.Decimal;
          currency: string;
          paidAt: Date;
          method: string;
        },
        Date,
      ];
      expect(id).toBe('pay-1');
      expect(input.amount.toString()).toBe('25');
      expect(input.currency).toBe('BYN');
      expect(input.paidAt).toEqual(new Date(dto.paidAt));
      expect(input).toMatchObject({
        method: SubscriptionPaymentMethod.ERIP,
        reference: 'ERIP-1',
        adminNote: null,
        actor: { id: 'admin-1', role: BillingActorRole.ADMIN },
      });
      expect(now).toBe(NOW);
      expect(result).toEqual({ payment: ctx.paid, brandName: 'Brand brand-1' });
    });
  });

  it('searches by the number of a payment and by the business at once', async () => {
    const { service, payments } = setup();
    await service.search({ page: 2, pageSize: 10, search: '123' });
    expect(payments.search.mock.calls[0][0]).toMatchObject({
      search: { number: 123, brandIds: ['brand-7'] },
    });
    expect(payments.search.mock.calls[0][2]).toEqual({ skip: 10, take: 10 });

    await service.search({ page: 1, pageSize: 10, search: 'Локон' });
    expect(payments.search.mock.calls[1][0]).toMatchObject({
      search: { number: null, brandIds: ['brand-7'] },
    });
  });

  it('the summary compares a month with the month before, currencies apart', async () => {
    const { service, payments } = setup();
    const total = (
      currency: string,
      purpose: SubscriptionPaymentPurpose,
      amount: string,
    ) => ({ currency, purpose, amount: new Prisma.Decimal(amount), count: 2 });
    payments.receivedTotals.mockResolvedValueOnce([
      total('BYN', SubscriptionPaymentPurpose.PLAN, '59.10'),
      total('BYN', SubscriptionPaymentPurpose.AI_CLIENT_BOOKING, '29'),
      total('KZT', SubscriptionPaymentPurpose.PLAN, '9000'),
    ]);
    payments.pendingTotals.mockResolvedValue([
      { currency: 'BYN', amount: new Prisma.Decimal('29'), count: 1 },
    ]);
    const summary = PaymentsSummaryDto.of(
      await service.summary({
        from: '2026-02-28T21:00:00Z',
        to: '2026-03-31T21:00:00Z',
      }),
    );
    expect(payments.receivedTotals.mock.calls[1]).toEqual([
      new Date('2026-01-31T21:00:00Z'),
      new Date('2026-02-28T21:00:00Z'),
    ]);
    const nothing = {
      total: '0.00',
      plans: '0.00',
      ai: '0.00',
      other: '0.00',
      count: 0,
    };
    expect(summary.currencies).toEqual([
      {
        currency: 'BYN',
        received: {
          total: '88.10',
          plans: '59.10',
          ai: '29.00',
          other: '0.00',
          count: 4,
        },
        previous: nothing,
        openAmount: '29.00',
        openCount: 1,
      },
      {
        currency: 'KZT',
        received: {
          total: '9000.00',
          plans: '9000.00',
          ai: '0.00',
          other: '0.00',
          count: 2,
        },
        previous: nothing,
        openAmount: '0.00',
        openCount: 0,
      },
    ]);
  });
});
