import { AiFeature, BillingPeriod } from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { PaymentWay } from '../../enums/payment-way.enum.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { AI_PACKS, aiAddon, aiTerms } from '../../testing/ai-addon.fixtures.js';
import {
  NOW,
  payment,
  rejection,
  subscription,
  TX,
} from '../../testing/owner-billing.fixtures.js';
import { ownerBillingHarness } from '../../testing/owner-billing.harness.js';
import { BrandAiPurchaseService } from './brand-ai-purchase.service.js';

const IP = '127.0.0.1';

function setup(
  own: Partial<SubscriptionWithPlan> = {},
  terms: Partial<AiAddonTerms> = {},
) {
  const h = ownerBillingHarness({ subscription: subscription(own) });
  const addons = {
    terms: vi.fn().mockResolvedValue(null),
    termsOf: vi.fn(async (locked: SubscriptionWithPlan) =>
      aiTerms({ subscription: locked, ...terms }),
    ),
  };
  const requests = { createForAi: vi.fn().mockResolvedValue(payment()) };
  const packs = { findAll: async () => AI_PACKS };
  const renewalQuotes = {
    afterAiPayment: vi.fn().mockResolvedValue(null),
    isStoppedBy: vi.fn().mockResolvedValue(false),
  };
  const renewals = { agreement: vi.fn() };
  const service = new BrandAiPurchaseService(
    h.subscriptions,
    addons as never,
    packs as never,
    h.sales(packs, addons),
    requests as never,
    {} as never,
    h.starts,
    h.checks,
    renewalQuotes as never,
    renewals as never,
  );
  return { service, addons, requests, renewalQuotes, renewals };
}

describe('BrandAiPurchaseService', () => {
  afterEach(() => vi.restoreAllMocks());

  const dto = {
    dialogs: 150,
    billingPeriod: BillingPeriod.MONTH,
    expectedAmount: '29.00',
    way: PaymentWay.MANUAL,
  };

  it('asks for the sum counted under the lock', async () => {
    const { service, addons, requests } = setup();
    const result = await service.request('brand-1', dto, 'user-1', IP, NOW);
    expect(result.payment.id).toBe('pay-1');
    expect(addons.termsOf).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'brand-1' }),
      AiFeature.CLIENT_BOOKING,
      TX,
      NOW,
    );
    const [, { quote, actor }, tx] = requests.createForAi.mock.calls[0];
    expect(quote.price.amount.toFixed(2)).toBe('29.00');
    expect(actor.id).toBe('user-1');
    expect(tx).toBe(TX);
  });

  it.each([
    [
      'a suspended business',
      { suspendedAt: NOW },
      {},
      {},
      ErrorCode.SUBSCRIPTION_SUSPENDED,
    ],
    [
      'the AI switched off by support',
      {},
      { addon: aiAddon({ disabledAt: NOW }) },
      {},
      ErrorCode.AI_OFF,
    ],
    [
      'a sum the owner has not seen',
      {},
      {},
      { expectedAmount: '19.00' },
      ErrorCode.AI_QUOTE_CHANGED,
    ],
    [
      'a pack nobody sells',
      {},
      {},
      { dialogs: 200 },
      ErrorCode.AI_PACK_NOT_AVAILABLE,
    ],
  ])('takes no money: %s', async (_, own, terms, asked, { code }) => {
    const { service, requests } = setup(own, terms);
    const error = await rejection(
      service.request('brand-1', { ...dto, ...asked }, 'user-1', IP, NOW),
    );
    expect(error.errorCode).toBe(code);
    expect(requests.createForAi).not.toHaveBeenCalled();
  });

  it('counts nothing for a business without a subscription', async () => {
    const error = await rejection(setup().service.quote('brand-1', dto, NOW));
    expect(error.errorCode).toBe(ErrorCode.SUBSCRIPTION_NOT_STARTED.code);
  });
});
