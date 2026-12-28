import { randomUUID } from 'node:crypto';
import {
  AiAddonPaymentKind,
  BillingPeriod,
  Prisma,
  SubscriptionPaymentMethod,
} from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { memoryBilling } from '../../testing/memory-billing.js';
import {
  minsk,
  PRO,
  START,
  subscription,
  withoutPrices,
} from '../../testing/subscription.fixtures.js';

const NOW = new Date('2026-11-20T10:00:00Z');
const admin = BillingActors.admin('admin-1');

const TRIAL = subscription();
const PAID = subscription({
  planId: START.id,
  plan: withoutPrices(START),
  billingPeriod: BillingPeriod.MONTH,
  billingAnchorDay: 31,
  trialEndsAt: minsk('2026-10-31'),
  paidUntil: minsk('2026-11-30'),
  accessEndsAt: minsk('2026-11-30'),
});
const ENDED = { ...PAID, accessEndsAt: minsk('2026-10-31') };
ENDED.paidUntil = ENDED.accessEndsAt;

const money = {
  amount: new Prisma.Decimal('29'),
  currency: 'BYN',
  method: SubscriptionPaymentMethod.ERIP,
  reference: null,
  adminNote: null,
  replacePending: false,
  actor: admin,
};

/** «New end» in the window is the end after the payment. */
describe('PaymentPreviewService', () => {
  describe.each([
    ['the trial', TRIAL],
    ['a paid period', PAID],
    ['an ended period', ENDED],
  ])('from %s', (_, current) => {
    it.each([
      ['the same plan, a month', START, BillingPeriod.MONTH],
      ['the same plan, a year', START, BillingPeriod.YEAR],
      ['another plan, the rest is converted', PRO, BillingPeriod.MONTH],
    ])('a recorded payment: %s', async (__, plan, billingPeriod) => {
      const m = memoryBilling(current, NOW);
      const input = {
        plan: withoutPrices(plan),
        billingPeriod,
        paidAt: new Date('2026-11-20T08:00:00Z'),
      };
      const preview = await m.previews.ofRecorded('brand-1', input, NOW);
      expect(m.store.payments.size).toBe(0);

      const payment = await m.manual.recordPayment(
        'brand-1',
        { ...money, ...input, operationId: randomUUID() },
        NOW,
      );
      expect(preview.accessUntil).toEqual(m.current().accessEndsAt);
      expect(preview.periodStart).toEqual(payment.periodStart);
      expect(preview.periodEnd).toEqual(payment.periodEnd);
    });

    it('a confirmed request', async () => {
      const m = memoryBilling(current, NOW);
      const { id, amount, currency } = await m.request();
      const preview = await m.previews.ofRequest(id, NOW, NOW);
      await m.confirmation.confirm(
        id,
        { ...money, amount, currency, paidAt: NOW },
        NOW,
      );
      expect(preview.accessUntil).toEqual(m.current().accessEndsAt);
    });
  });

  it('the AI: new months, then a bigger pack for them', async () => {
    const m = memoryBilling(PAID, NOW);
    const ai = {
      kind: AiAddonPaymentKind.PERIOD as AiAddonPaymentKind,
      dialogs: 150,
      billingPeriod: BillingPeriod.YEAR,
      paidAt: NOW,
    };
    for (const input of [
      ai,
      { ...ai, kind: AiAddonPaymentKind.UPGRADE, dialogs: 500 },
    ]) {
      const preview = await m.previews.ofRecorded('brand-1', input, NOW);
      const payment = await m.manual.recordAiPayment(
        'brand-1',
        { ...money, ...input, operationId: randomUUID() },
        NOW,
      );
      expect(preview.accessUntil).toEqual(payment.periodEnd);
      expect(preview.periodStart).toEqual(payment.periodStart);
    }
    expect(m.store.months).toHaveLength(12);
    expect(m.store.months.every(({ dialogs }) => dialogs === 500)).toBe(true);
    // The plan is not touched.
    expect(m.current().accessEndsAt).toEqual(PAID.accessEndsAt);
  });

  it('refuses what the payment would refuse', async () => {
    const m = memoryBilling(PAID, NOW);
    const input = {
      plan: withoutPrices(START),
      billingPeriod: BillingPeriod.MONTH,
      paidAt: minsk('2026-12-20'),
    };
    await expect(
      m.previews.ofRecorded('brand-1', input, NOW),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID.code,
    });
    const { id, amount, currency } = await m.request();
    await expect(
      m.previews.ofRequest(id, minsk('2026-11-01'), NOW),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID.code,
    });
    await m.confirmation.confirm(
      id,
      { ...money, amount, currency, paidAt: NOW },
      NOW,
    );
    await expect(m.previews.ofRequest(id, NOW, NOW)).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE.code,
    });
  });
});
