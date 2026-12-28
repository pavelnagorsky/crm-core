import { randomUUID } from 'node:crypto';
import {
  AiAddonPaymentKind,
  BillingPeriod,
  Prisma,
  SubscriptionPaymentMethod,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { memoryBilling } from '../../testing/memory-billing.js';
import {
  START,
  subscription,
  withoutPrices,
} from '../../testing/subscription.fixtures.js';

const NOW = new Date('2026-11-20T10:00:00Z');
const money = {
  amount: new Prisma.Decimal('29'),
  currency: 'BYN',
  paidAt: NOW,
  method: SubscriptionPaymentMethod.ERIP,
  reference: null,
  adminNote: null,
  actor: BillingActors.admin('admin-1'),
};

function setup() {
  const m = memoryBilling(subscription(), NOW);
  /** Both have read the request, then take the lock in this order. */
  const sideBySide = async (
    first: () => Promise<unknown>,
    second: () => Promise<unknown>,
  ) => {
    let release = () => {};
    void m.store.db.$transaction(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const results = [];
    for (const run of [first, second]) {
      results.push(run());
      await new Promise(setImmediate);
    }
    release();
    return Promise.allSettled(results);
  };
  return {
    ...m,
    sideBySide,
    record: (replacePending: boolean, operationId = randomUUID() as string) =>
      m.manual.recordPayment(
        'brand-1',
        {
          ...money,
          operationId,
          plan: withoutPrices(START),
          billingPeriod: BillingPeriod.MONTH,
          replacePending,
        },
        NOW,
      ),
    confirm: (id: string) => m.confirmation.confirm(id, money, NOW),
    paid: () =>
      [...m.store.payments.values()].filter(
        ({ status }) => status === SubscriptionPaymentStatus.PAID,
      ),
  };
}

/** The same money must never be applied twice. */
describe('An open request and a payment recorded by hand', () => {
  it('the request stops the payment and is named in the answer', async () => {
    const m = setup();
    const request = await m.request();
    await expect(m.record(false)).rejects.toMatchObject({
      errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_PENDING.code,
      payload: {
        paymentId: request.id,
        displayNumber: 'KL-000001',
        status: SubscriptionPaymentStatus.PENDING,
        amount: '29.00',
        currency: 'BYN',
      },
    });
    expect(m.paid()).toHaveLength(0);
  });

  it('the same payment sent twice is one payment', async () => {
    const m = setup();
    const id = randomUUID();
    const first = await m.record(false, id);
    expect(await m.record(false, id)).toMatchObject({ id: first.id });
    expect(m.paid()).toHaveLength(1);
  });

  it('replacePending closes the request', async () => {
    const m = setup();
    const { id } = await m.request();
    await m.record(true);
    expect(m.store.payments.get(id)).toMatchObject({
      status: SubscriptionPaymentStatus.CANCELED,
      failureReason: 'paid_otherwise',
    });
    expect(m.paid()).toHaveLength(1);
  });

  it('an open request for the plan does not stop a payment for the AI', async () => {
    const m = setup();
    await m.request();
    await m.manual.recordAiPayment(
      'brand-1',
      {
        ...money,
        operationId: randomUUID(),
        kind: AiAddonPaymentKind.PERIOD,
        dialogs: 150,
        billingPeriod: BillingPeriod.MONTH,
        replacePending: false,
      },
      NOW,
    );
    expect(m.paid()).toHaveLength(1);
  });

  it.each([true, false])(
    'side by side, the confirmation is first (replacePending: %s): one payment',
    async (replacePending) => {
      const m = setup();
      const { id } = await m.request();
      const [confirmed, recorded] = await m.sideBySide(
        () => m.confirm(id),
        () => m.record(replacePending),
      );
      expect(confirmed.status).toBe('fulfilled');
      expect(recorded).toMatchObject({
        status: 'rejected',
        reason: {
          errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_PENDING.code,
          payload: { paymentId: id, status: SubscriptionPaymentStatus.PAID },
        },
      });
      expect(m.paid()).toHaveLength(1);
    },
  );

  it('side by side, the recorded payment is first: one payment', async () => {
    const m = setup();
    const { id } = await m.request();
    const [recorded, confirmed] = await m.sideBySide(
      () => m.record(true),
      () => m.confirm(id),
    );
    expect(recorded.status).toBe('fulfilled');
    expect(confirmed).toMatchObject({
      status: 'rejected',
      reason: {
        errorCode: ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE.code,
      },
    });
    expect(m.paid()).toHaveLength(1);
  });

  it('two confirmations: one payment', async () => {
    const m = setup();
    const { id } = await m.request();
    const results = await Promise.all([m.confirm(id), m.confirm(id)]);
    expect(results.map(({ applied }) => applied)).toEqual([true, false]);
    expect(m.paid()).toHaveLength(1);
  });
});
