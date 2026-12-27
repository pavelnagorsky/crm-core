import {
  BillingActorRole,
  BillingPeriod,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SubscriptionPaymentProvider,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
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
    provider: SubscriptionPaymentProvider.OFFLINE,
    status: SubscriptionPaymentStatus.PENDING,
    method: null,
    externalId: null,
    providerData: null,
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
  const payments = { findById: vi.fn() };
  const confirmation = { confirm: vi.fn() };
  const brands = { findName: vi.fn(async (id: string) => `Brand ${id}`) };
  const service = new AdminSubscriptionPaymentsService(
    payments as never,
    confirmation as never,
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
});
