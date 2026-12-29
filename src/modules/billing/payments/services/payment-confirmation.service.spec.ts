import { NotFoundException } from '@nestjs/common';
import {
  BillingPlanPricingMode,
  SubscriptionPaymentMethod,
  PaymentSource,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { noOperations, nothingOnline } from '../../testing/online.stubs.js';
import {
  APPLIED_PERIOD,
  APPLIED_PROJECTION,
  minsk,
  paidSubscription,
  PaymentMocks,
  paymentMocks,
  pendingPayment,
  PRO_PLAN,
  START_PLAN,
} from '../../testing/payment.fixtures.js';
import { PaymentCompletionService } from './payment-completion.service.js';
import { PaymentConfirmationService } from './payment-confirmation.service.js';

describe('PaymentConfirmationService', () => {
  const now = new Date('2026-11-20T10:00:00Z');
  const admin = BillingActors.admin('admin-1');
  const paidAt = new Date('2026-11-20T09:30:00Z');
  const input = (overrides = {}) => ({
    paidAt,
    method: SubscriptionPaymentMethod.ERIP,
    reference: 'erip-1',
    actor: admin,
    ...overrides,
  });

  let m: PaymentMocks;
  let service: PaymentConfirmationService;

  beforeEach(() => {
    m = paymentMocks();
    service = new PaymentConfirmationService(
      m.payments,
      m.subscriptions as never,
      new PaymentCompletionService(
        m.application,
        {} as never,
        {} as never,
        m.events as never,
        m.publisher as never,
      ),
      nothingOnline(),
      noOperations(),
    );
    m.db.subscriptionPayment.findUnique.mockResolvedValue(pendingPayment());
    m.tx.subscriptionPayment.findUnique.mockResolvedValue(pendingPayment());
  });

  describe('confirm', () => {
    it('marks the payment PAID, applies it and writes the period', async () => {
      const result = await service.confirm('pay-1', input(), now);

      expect(m.periods.project).toHaveBeenCalledWith(
        paidSubscription(),
        {
          planId: pendingPayment().planId,
          billingPeriod: pendingPayment().billingPeriod,
          paidAt,
        },
        m.tx,
        now,
        undefined,
      );
      // PAID and the period in one write: the database requires both together.
      expect(m.tx.subscriptionPayment.update).toHaveBeenCalledTimes(1);
      expect(m.tx.subscriptionPayment.update).toHaveBeenCalledWith({
        where: {
          id: 'pay-1',
          status: {
            in: [
              SubscriptionPaymentStatus.PENDING,
              SubscriptionPaymentStatus.CANCELED,
              SubscriptionPaymentStatus.EXPIRED,
              SubscriptionPaymentStatus.FAILED,
            ],
          },
        },
        data: expect.objectContaining({
          status: SubscriptionPaymentStatus.PAID,
          paidAt,
          confirmedAt: now,
          method: SubscriptionPaymentMethod.ERIP,
          reference: 'erip-1',
          confirmedById: 'admin-1',
          failureReason: null,
          periodStart: APPLIED_PERIOD.periodStart,
          periodEnd: APPLIED_PERIOD.periodEnd,
        }),
      });
      expect(m.periods.applyPayment).toHaveBeenCalledWith(
        paidSubscription(),
        expect.objectContaining({ status: SubscriptionPaymentStatus.PAID }),
        APPLIED_PROJECTION,
        admin,
        m.tx,
        now,
        undefined,
      );
      expect(result.status).toBe(SubscriptionPaymentStatus.PAID);
      expect(m.subscriptions.invalidate).toHaveBeenCalledWith('brand-1');
    });

    it.each([
      SubscriptionPaymentStatus.EXPIRED,
      SubscriptionPaymentStatus.CANCELED,
    ])('an admin can confirm a %s request', async (status) => {
      m.db.subscriptionPayment.findUnique.mockResolvedValue(
        pendingPayment({ status }),
      );
      await expect(
        service.confirm('pay-1', input(), now),
      ).resolves.toMatchObject({
        status: SubscriptionPaymentStatus.PAID,
      });
    });

    const custom = {
      ...PRO_PLAN,
      pricingMode: BillingPlanPricingMode.CUSTOM,
    };
    it.each([
      ['the brand is on «Сеть» now', START_PLAN, custom],
      ['the request was for «Сеть»', custom, START_PLAN],
    ])('an old request is refused when %s', async (_, requested, now_) => {
      m.tx.subscriptionPayment.findUnique.mockResolvedValue({
        ...pendingPayment({ planId: requested.id }),
        plan: requested,
      });
      m.subscriptions.withLock.mockImplementation((_brandId, work) =>
        work(paidSubscription({ planId: now_.id, plan: now_ }), m.tx),
      );
      await expect(
        service.confirm('pay-1', input(), now),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.BILLING_PLAN_NOT_AVAILABLE.code,
      });
      expect(m.periods.applyPayment).not.toHaveBeenCalled();
    });

    it('a second admin confirmation is rejected', async () => {
      m.db.subscriptionPayment.findUnique.mockResolvedValue(
        pendingPayment({ status: SubscriptionPaymentStatus.PAID }),
      );
      await expect(
        service.confirm('pay-1', input(), now),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE.code,
        payload: {
          status: SubscriptionPaymentStatus.PAID,
          source: PaymentSource.MANUAL,
        },
      });
      expect(m.periods.applyPayment).not.toHaveBeenCalled();
    });

    it('a concurrent confirmation does not apply the payment twice', async () => {
      m.tx.subscriptionPayment.findUnique.mockResolvedValue(
        pendingPayment({ status: SubscriptionPaymentStatus.PAID, paidAt }),
      );
      await service.confirm('pay-1', input(), now);
      expect(m.periods.project).not.toHaveBeenCalled();
      expect(m.periods.applyPayment).not.toHaveBeenCalled();
      expect(m.tx.subscriptionPayment.update).not.toHaveBeenCalled();
      expect(m.publisher.publish).not.toHaveBeenCalled();
    });

    it.each([PaymentSource.GIFT, PaymentSource.ONLINE])(
      'an admin cannot confirm %s',
      async (source) => {
        m.db.subscriptionPayment.findUnique.mockResolvedValue(
          pendingPayment({ source }),
        );
        await expect(
          service.confirm('pay-1', input(), now),
        ).rejects.toMatchObject({
          errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE.code,
        });
      },
    );

    it('an unknown payment is not found', async () => {
      m.db.subscriptionPayment.findUnique.mockResolvedValue(null);
      await expect(
        service.confirm('nope', input(), now),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('accepts paidAt a little after the server clock', async () => {
      await expect(
        service.confirm(
          'pay-1',
          input({ paidAt: new Date(now.getTime() + 30_000) }),
          now,
        ),
      ).resolves.toMatchObject({ status: SubscriptionPaymentStatus.PAID });
    });

    it.each([
      ['in the future', new Date('2026-11-20T10:05:00Z')],
      ['before the request day', minsk('2026-11-19')],
    ])('rejects paidAt %s', async (_label, date) => {
      await expect(
        service.confirm('pay-1', input({ paidAt: date }), now),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID.code,
      });
      expect(m.db.$transaction).not.toHaveBeenCalled();
    });
  });
});
