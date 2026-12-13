import { BonusSpendScope, Prisma } from '@prisma/client';
import {
  bonusLimit,
  bonusLineShares,
  bonusPaymentIneligibility,
  bonusPaymentInfo,
} from './bonus-payment.rules.js';

const d = (value: string | number) => new Prisma.Decimal(value);
const terms = (spendScope: BonusSpendScope = BonusSpendScope.SERVICES, maxPaymentPercent = 30) => ({
  enabled: true,
  maxPaymentPercent,
  spendScope,
});
// Haircut 60.00 and shampoo 40.00 (docs/loyalty-stage2-api.md, section 6).
const base = { services: d('60.00'), products: d('40.00') };
const account = (balance: number) => ({ id: 'acc', clientId: 'client-1', balance: d(balance) }) as never;

describe('bonus payment rules', () => {
  it('the limit follows bonusSpendScope: 18 for services, 30 with products; floor of the percent', () => {
    expect(bonusLimit(base, terms())).toBe(18);
    expect(bonusLimit(base, terms(BonusSpendScope.SERVICES_AND_PRODUCTS))).toBe(30);
    expect(bonusLimit({ services: d('48.00'), products: d(0) }, terms())).toBe(14);
  });

  it.each([
    ['program off', { ...terms(), enabled: false }, 'client-1', account(100), 5, 'BONUS_PROGRAM_DISABLED', {}],
    ['never set up', null, 'client-1', account(100), 5, 'BONUS_PROGRAM_DISABLED', {}],
    ['no client', terms(), null, null, 5, 'BONUS_NO_CLIENT', {}],
    ['above the balance', terms(), 'client-1', account(10), 11, 'BONUS_BALANCE_EXCEEDED', { balance: 10 }],
    ['no account yet', terms(), 'client-1', null, 1, 'BONUS_BALANCE_EXCEEDED', { balance: 0 }],
    ['above the limit', terms(), 'client-1', account(100), 19, 'BONUS_LIMIT_EXCEEDED', { maxAmount: 18 }],
  ] as const)('%s', (_name, program, clientId, acc, amount, code, value) => {
    const problem = bonusPaymentIneligibility(acc, d(amount), { terms: program, clientId, base });
    expect(problem?.error.code).toBe(code);
    expect(problem?.responseValue).toEqual(value);
  });

  it('passes within the balance and the limit', () => {
    expect(
      bonusPaymentIneligibility(account(100), d(18), { terms: terms(), clientId: 'client-1', base }),
    ).toBeNull();
  });

  it('payment window: max of balance and limit; NO_ELIGIBLE_ITEMS without services in SERVICES', () => {
    expect(bonusPaymentInfo(terms(), 'client-1', account(10), base)).toMatchObject({
      available: true,
      maxAmount: 10,
      balance: 10,
    });
    expect(
      bonusPaymentInfo(terms(), 'client-1', account(10), { services: d(0), products: d('40.00') }),
    ).toMatchObject({ available: false, reason: 'NO_ELIGIBLE_ITEMS', maxAmount: 0, balance: 10 });
    expect(bonusPaymentInfo(terms(), 'client-1', account(0), base).reason).toBe('NO_BALANCE');
    expect(bonusPaymentInfo(terms(), null, null, base).reason).toBe('NO_CLIENT');
  });

  it('spreads bonuses over lines by price, the remainder to the most expensive line', () => {
    const lines = [
      { id: 'cut', amount: d('60.00'), product: false },
      { id: 'nails', amount: d('40.00'), product: false },
      { id: 'cream', amount: d('30.00'), product: true },
    ];
    const shares = bonusLineShares(lines, d(20), BonusSpendScope.SERVICES);
    expect([...shares].map(([id, share]) => [id, share.toFixed(2)])).toEqual([
      ['cut', '12.00'],
      ['nails', '8.00'],
      ['cream', '0.00'],
    ]);
    const thirds = bonusLineShares(
      [
        { id: 'a', amount: d('10.00'), product: false },
        { id: 'b', amount: d('10.00'), product: false },
        { id: 'c', amount: d('10.01'), product: false },
      ],
      d(10),
      BonusSpendScope.SERVICES,
    );
    expect([...thirds.values()].map((share) => share.toFixed(2))).toEqual(['3.33', '3.33', '3.34']);
    const withProducts = bonusLineShares(lines, d(13), BonusSpendScope.SERVICES_AND_PRODUCTS);
    expect(withProducts.get('cream')!.toFixed(2)).toBe('3.00');
  });
});
