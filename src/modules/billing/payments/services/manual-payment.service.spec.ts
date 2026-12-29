import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  BillingActorRole,
  BillingPeriod,
  BillingPlanPricingMode,
  Prisma,
  SubscriptionPaymentMethod,
  PaymentSource,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import {
  APPLIED_PERIOD,
  PaymentMocks,
  paymentMocks,
  pendingPayment,
  PRO_PLAN,
  START_PLAN,
} from '../../testing/payment.fixtures.js';
import { noOperations, nothingOnline } from '../../testing/online.stubs.js';
import { ManualPaymentService } from './manual-payment.service.js';

describe('ManualPaymentService', () => {
  const now = new Date('2026-11-20T10:00:00Z');
  const admin = BillingActors.admin('admin-1');

  let m: PaymentMocks;
  let service: ManualPaymentService;

  beforeEach(() => {
    m = paymentMocks();
    service = new ManualPaymentService(
      m.subscriptions as never,
      m.application,
      m.settings as never,
      m.plans as never,
      {} as never,
      m.payments,
      nothingOnline(),
      noOperations(),
    );
  });

  describe('recordPayment', () => {
    const input = (overrides = {}) => ({
      operationId: randomUUID(),
      plan: START_PLAN,
      billingPeriod: BillingPeriod.MONTH,
      amount: new Prisma.Decimal('29'),
      currency: 'byn',
      paidAt: new Date('2026-11-19T12:00:00Z'),
      method: SubscriptionPaymentMethod.BANK_TRANSFER,
      reference: 'pp-17',
      adminNote: null,
      replacePending: true,
      actor: admin,
      ...overrides,
    });

    it('creates a PAID MANUAL payment and applies it', async () => {
      const result = await service.recordPayment('brand-1', input(), now);

      expect(
        m.tx.subscriptionPayment.create.mock.calls[0][0].data,
      ).toMatchObject({
        source: PaymentSource.MANUAL,
        status: SubscriptionPaymentStatus.PAID,
        currency: 'BYN',
        countryCode: 'BY',
        paidAt: new Date('2026-11-19T12:00:00Z'),
        confirmedAt: now,
        confirmedById: 'admin-1',
        createdByRole: BillingActorRole.ADMIN,
        // PAID and the period in one write: the database requires both together.
        periodStart: APPLIED_PERIOD.periodStart,
        periodEnd: APPLIED_PERIOD.periodEnd,
      });
      expect(m.tx.subscriptionPayment.update).not.toHaveBeenCalled();
      expect(m.periods.applyPayment).toHaveBeenCalledTimes(1);
      expect(m.periods.applyPayment.mock.calls[0][6]).toBeUndefined();
      expect(result).toMatchObject({
        periodStart: APPLIED_PERIOD.periodStart,
        periodEnd: APPLIED_PERIOD.periodEnd,
      });
      expect(m.subscriptions.invalidate).toHaveBeenCalledWith('brand-1');
      expect(m.publishedTypes()).toEqual(['billing.payment-received']);
      expect(m.publisher.publish.mock.calls[0][2]).toMatchObject({
        brandId: 'brand-1',
        data: { complimentary: false },
      });
    });

    it.each([START_PLAN, PRO_PLAN])('closes the open request', async (plan) => {
      const open = pendingPayment({ id: 'pay-old' });
      m.db.subscriptionPayment.findMany.mockResolvedValue([open]);
      m.tx.subscriptionPayment.findFirst
        .mockResolvedValueOnce(open)
        .mockResolvedValueOnce(null);
      m.tx.subscriptionPayment.findMany.mockResolvedValue([open]);
      await service.recordPayment('brand-1', input({ plan }), now);
      expect(m.tx.subscriptionPayment.update).toHaveBeenCalledWith({
        where: { id: 'pay-old' },
        data: {
          status: SubscriptionPaymentStatus.CANCELED,
          failureReason: 'paid_otherwise',
        },
      });
    });

    it('refuses when a payment by a link has got its money meanwhile', async () => {
      const byLink = pendingPayment({ id: 'pay-link', linkId: 'link-1' });
      m.db.subscriptionPayment.findMany.mockResolvedValue([byLink]);
      m.tx.subscriptionPayment.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...byLink,
          status: SubscriptionPaymentStatus.PAID,
        });
      await expect(
        service.recordPayment('brand-1', input(), now),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_PENDING.code,
      });
      expect(m.tx.subscriptionPayment.create).not.toHaveBeenCalled();
    });

    it('refuses «Сеть» before its terms are agreed', async () => {
      const plan = {
        ...PRO_PLAN,
        id: 'network',
        pricingMode: BillingPlanPricingMode.CUSTOM,
      };
      await expect(
        service.recordPayment('brand-1', input({ plan }), now),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.BILLING_PLAN_NOT_AVAILABLE.code,
      });
      expect(m.tx.subscriptionPayment.create).not.toHaveBeenCalled();
    });

    it('rejects a zero amount and a future date', async () => {
      await expect(
        service.recordPayment(
          'brand-1',
          input({ amount: new Prisma.Decimal(0) }),
          now,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.recordPayment(
          'brand-1',
          input({ paidAt: new Date('2026-11-21T00:00:00Z') }),
          now,
        ),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID.code,
      });
      expect(m.tx.subscriptionPayment.create).not.toHaveBeenCalled();
    });
  });
});
