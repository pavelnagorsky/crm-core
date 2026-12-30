import { HttpStatus } from '@nestjs/common';
import { BillingActorRole, BillingPeriod } from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PaymentWay } from '../../enums/payment-way.enum.js';
import { PaymentNextActionType } from '../../enums/payment-next-action-type.enum.js';
import { PaymentRequestInput } from '../../interfaces/payment-request-input.interface.js';
import {
  billingSettings,
  EXPIRED,
  NOW,
  payment,
  rejection,
  subscription,
  TX,
} from '../../testing/owner-billing.fixtures.js';
import { ownerBillingHarness } from '../../testing/owner-billing.harness.js';
import { BrandPaymentRequestService } from './brand-payment-request.service.js';

const IP = '127.0.0.1';

function setup(options: Parameters<typeof ownerBillingHarness>[0] = {}) {
  const h = ownerBillingHarness(options);
  const requests = {
    create: vi.fn(
      async (_sub: unknown, input: PaymentRequestInput, _tx: unknown) =>
        payment({
          amount: input.price.amount,
          currency: input.price.currency,
          countryCode: input.price.countryCode,
        }),
    ),
  };
  const renewalQuotes = {
    afterPlanPayment: vi.fn().mockResolvedValue(null),
    isStoppedBy: vi.fn().mockResolvedValue(false),
  };
  const renewals = { agreement: vi.fn() };
  const service = new BrandPaymentRequestService(
    {} as never,
    h.subscriptions,
    requests as never,
    h.sales(),
    h.usage,
    {} as never,
    h.starts,
    h.checks,
    renewalQuotes as never,
    renewals as never,
    h.plans as never,
    { read: async () => h.settings } as never,
  );
  return { ...h, service, requests, renewalQuotes, renewals };
}

describe('BrandPaymentRequestService', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('request', () => {
    const dto = {
      planCode: 'solo',
      billingPeriod: BillingPeriod.MONTH,
      expectedAmount: '25.00',
      way: PaymentWay.MANUAL,
    };

    it('rejects a FREE brand with SUBSCRIPTION_NOT_STARTED', async () => {
      const { service, requests } = setup({ subscription: null });

      const error = await rejection(
        service.request('brand-1', dto, 'user-1', IP, NOW),
      );

      expect(error.errorCode).toBe(ErrorCode.SUBSCRIPTION_NOT_STARTED.code);
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(requests.create).not.toHaveBeenCalled();
    });

    it('charges the current price of the pricing country', async () => {
      const { service, requests } = setup({
        subscription: subscription({ countryCode: 'PL' }),
      });

      await service.request('brand-1', dto, 'user-1', IP, NOW);

      const input = requests.create.mock.calls[0][1];
      expect(input.plan.code).toBe('solo');
      expect(input.actor).toEqual({
        id: 'user-1',
        role: BillingActorRole.OWNER,
      });
      expect(input.price.countryCode).toBe('BY');
      expect(input.price.currency).toBe('BYN');
      expect(input.price.amount.toString()).toBe('25');
      expect(requests.create.mock.calls[0][2]).toBe(TX);
    });

    it('uses the own country when it has prices', async () => {
      const { service, requests } = setup({
        subscription: subscription({ countryCode: 'KZ' }),
      });

      await service.request(
        'brand-1',
        { ...dto, expectedAmount: '5000.00' },
        'user-1',
        IP,
        NOW,
      );

      const input = requests.create.mock.calls[0][1];
      expect(input.price).toMatchObject({ countryCode: 'KZ', currency: 'KZT' });
      expect(input.price.amount.toString()).toBe('5000');
    });

    it('returns INSTRUCTIONS for a MANUAL request', async () => {
      const { service, subscriptions } = setup();

      const result = await service.request('brand-1', dto, 'user-1', IP, NOW);

      expect(result.nextAction).toEqual({
        type: PaymentNextActionType.INSTRUCTIONS,
        reference: 'KL-000123',
        amount: '25.00',
        currency: 'BYN',
        expiresAt: new Date('2026-06-29T00:00:00Z'),
      });
      expect(subscriptions.invalidate).toHaveBeenCalledWith('brand-1');
    });

    it('rejects a plan that does not fit the usage', async () => {
      const { service, requests } = setup({
        usage: { staff: 5, locations: 1 },
      });

      const error = await rejection(
        service.request('brand-1', dto, 'user-1', IP, NOW),
      );

      expect(error.errorCode).toBe(ErrorCode.PLAN_USAGE_EXCEEDS_LIMITS.code);
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
      expect(error.payload).toEqual({
        staff: { limit: 2, used: 5 },
        locations: { limit: 1, used: 1 },
      });
      expect(requests.create).not.toHaveBeenCalled();
    });

    it.each([
      [
        'the price has changed since the owner saw it',
        { expectedAmount: '19.00' },
        ErrorCode.PAYMENT_QUOTE_CHANGED,
      ],
      [
        'nobody takes this money online',
        { way: PaymentWay.ONLINE },
        ErrorCode.ONLINE_PAYMENT_NOT_AVAILABLE,
      ],
    ])('creates nothing when %s', async (_, asked, { code }) => {
      const { service, requests } = setup();
      const error = await rejection(
        service.request('brand-1', { ...dto, ...asked }, 'user-1', IP, NOW),
      );
      expect(error.errorCode).toBe(code);
      expect(requests.create).not.toHaveBeenCalled();
    });

    it('refuses a suspended brand: money does not lift it', async () => {
      const { service, requests } = setup({
        subscription: subscription({ suspendedAt: NOW }),
      });

      const error = await rejection(
        service.request('brand-1', dto, 'user-1', IP, NOW),
      );

      expect(error.errorCode).toBe(ErrorCode.SUBSCRIPTION_SUSPENDED.code);
      expect(requests.create).not.toHaveBeenCalled();
    });

    it('takes the limits of the new plan, not the own ones of the current', async () => {
      const { service, requests } = setup({
        subscription: subscription({
          planId: 'other',
          customStaffLimit: 20,
          customLocationLimit: 4,
        }),
        usage: { staff: 5, locations: 1 },
      });

      const error = await rejection(
        service.request('brand-1', dto, 'user-1', IP, NOW),
      );

      expect(error.errorCode).toBe(ErrorCode.PLAN_USAGE_EXCEEDS_LIMITS.code);
      expect(requests.create).not.toHaveBeenCalled();
    });

    it('lets a blocked brand pay without the limit check', async () => {
      const { service, requests } = setup({
        subscription: subscription(EXPIRED),
        usage: { staff: 5, locations: 1 },
      });

      const result = await service.request('brand-1', dto, 'user-1', IP, NOW);

      expect(result.payment.id).toBe('pay-1');
      expect(requests.create).toHaveBeenCalledTimes(1);
    });

    it('still checks the limits of an EXPIRED brand while enforcement is off', async () => {
      const { service, requests } = setup({
        subscription: subscription(EXPIRED),
        settings: billingSettings({ enforcementEnabled: false }),
        usage: { staff: 5, locations: 1 },
      });

      const error = await rejection(
        service.request('brand-1', dto, 'user-1', IP, NOW),
      );

      expect(error.errorCode).toBe(ErrorCode.PLAN_USAGE_EXCEEDS_LIMITS.code);
      expect(requests.create).not.toHaveBeenCalled();
    });

    it('returns the payment with the next action', async () => {
      const { service } = setup();

      const result = await service.request('brand-1', dto, 'user-1', IP, NOW);

      expect(result.payment.id).toBe('pay-1');
      expect(result.nextAction.type).toBe(PaymentNextActionType.INSTRUCTIONS);
    });
  });
});
