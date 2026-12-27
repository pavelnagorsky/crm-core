import { randomUUID } from 'node:crypto';
import {
  AiAddonPaymentKind,
  BillingPeriod,
  Prisma,
  SubscriptionPaymentMethod,
} from '@prisma/client';
import { BillingActors } from '../../constants/billing-actors.js';
import { isOnGiftedDays, isPaying } from '../../rules/platform-money.rules.js';
import { memoryBilling } from '../../testing/memory-billing.js';
import {
  minsk,
  PRO,
  START,
  subscription,
  withoutPrices,
} from '../../testing/subscription.fixtures.js';
import { SubscriptionMoneyService } from './subscription-money.service.js';

const admin = BillingActors.admin('admin-1');

/** The real operations write the history, and the money is read from it. */
describe('SubscriptionMoneyService', () => {
  // The trial is over on 2026-12-01.
  const setup = () => {
    const m = memoryBilling(subscription(), minsk('2026-12-01'));
    const at = (date: string) => (m.clock.now = minsk(date));
    return {
      ...m,
      at,
      pay: (billingPeriod: BillingPeriod) =>
        m.manual.recordPayment(
          'brand-1',
          {
            plan: withoutPrices(START),
            billingPeriod,
            operationId: randomUUID(),
            amount: new Prisma.Decimal('29'),
            currency: 'BYN',
            paidAt: m.clock.now,
            method: SubscriptionPaymentMethod.ERIP,
            reference: null,
            adminNote: null,
            replacePending: false,
            actor: admin,
          },
          m.clock.now,
        ),
      gift: (days: number) =>
        m.prolongs.prolong(
          'brand-1',
          {
            days,
            reason: 'сбой',
            knownAccessEndsAt: m.current().accessEndsAt,
            actor: admin,
          },
          m.clock.now,
        ),
      toPro: () =>
        m.subscriptions.withLock('brand-1', (locked, tx) =>
          m.plans.changePlan(
            locked,
            withoutPrices(PRO),
            admin,
            tx,
            m.clock.now,
          ),
        ),
      paid: async () =>
        (await m.money.paidUntil([m.current()])).get('brand-1') ?? null,
    };
  };

  it('a year and a gift after it: pays till the end of the year', async () => {
    const m = setup();
    await m.pay(BillingPeriod.YEAR);
    m.at('2027-06-01');
    await m.gift(7);
    expect(await m.paid()).toEqual(minsk('2027-12-01'));
    expect(m.current().paidUntil).toEqual(minsk('2027-12-08'));
    expect(isPaying(await m.paid(), minsk('2027-11-30'))).toBe(true);
    expect(
      isOnGiftedDays(
        { paidUntil: m.current().paidUntil, moneyPaidUntil: await m.paid() },
        minsk('2027-12-02'),
      ),
    ).toBe(true);
  });

  it('a gift without a payment is never paid', async () => {
    const m = setup();
    await m.gift(7);
    expect(await m.paid()).toBeNull();
  });

  it('a payment for the AI only does not make the business a payer', async () => {
    const m = setup();
    await m.manual.recordAiPayment(
      'brand-1',
      {
        kind: AiAddonPaymentKind.PERIOD,
        dialogs: 150,
        billingPeriod: BillingPeriod.MONTH,
        operationId: randomUUID(),
        amount: new Prisma.Decimal('29'),
        currency: 'BYN',
        paidAt: m.clock.now,
        method: SubscriptionPaymentMethod.ERIP,
        reference: null,
        adminNote: null,
        replacePending: false,
        actor: admin,
      },
      m.clock.now,
    );
    expect(m.store.events).toHaveLength(1);
    expect(await m.paid()).toBeNull();
  });

  it('the plan changes, then a gift: paid is the converted end without the gift', async () => {
    const m = setup();
    await m.pay(BillingPeriod.YEAR);
    m.at('2027-06-01');
    await m.toPro();
    const converted = m.current().paidUntil!;
    expect(converted < minsk('2027-12-01')).toBe(true);
    await m.gift(30);
    expect(m.current().paidUntil! > converted).toBe(true);
    expect(await m.paid()).toEqual(converted);
  });

  it('a gift, then the plan changes: paid is what it would be without the gift, within a day', async () => {
    const [gifted, plain] = [setup(), setup()];
    for (const m of [gifted, plain]) {
      await m.pay(BillingPeriod.YEAR);
      m.at('2027-06-01');
    }
    await gifted.gift(60);
    await gifted.toPro();
    await plain.toPro();
    const paid = (await gifted.paid())!;
    const difference = paid.getTime() - plain.current().paidUntil!.getTime();
    expect(Math.abs(difference)).toBeLessThanOrEqual(86_400_000);
    expect(gifted.current().paidUntil! > paid).toBe(true);
  });

  it('the plan changes on the gifted days: they do not become paid', async () => {
    const m = setup();
    await m.pay(BillingPeriod.MONTH);
    await m.gift(60);
    m.at('2027-01-20');
    await m.toPro();
    expect(await m.paid()).toEqual(minsk('2027-01-01'));
    expect(isPaying(await m.paid(), m.clock.now)).toBe(false);
  });

  it('asks once for all businesses, not at all for none', async () => {
    const findMoneyEvents = vi.fn().mockResolvedValue([]);
    const service = new SubscriptionMoneyService({ findMoneyEvents } as never);
    await service.paidUntil([]);
    expect(findMoneyEvents).not.toHaveBeenCalled();
    await service.paidUntil([
      subscription(),
      subscription({ id: 'sub-2', brandId: 'brand-2' }),
    ]);
    expect(findMoneyEvents.mock.calls).toEqual([
      [['sub-1', 'sub-2'], undefined],
    ]);
  });
});
