import {
  NotAppliedReason,
  PaymentRefund,
  PaymentRefundState,
  PaymentSource,
  Prisma,
  ProviderTransaction,
  ProviderTransactionKind as Kind,
  SubscriptionPaymentStatus,
  TransactionDecision as Decision,
} from '@prisma/client';
import { MoneyAction } from '../enums/money-action.enum.js';
import { PaymentAction } from '../enums/payment-action.enum.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';
import { moneyActions } from '../rules/unresolved-money.rules.js';
import { PaymentMoneyCalculator } from './payment-money.calculator.js';

const amount = (value: number) => new Prisma.Decimal(value);

const row = (id: string, overrides: Partial<ProviderTransaction>) =>
  ({
    id,
    uid: `uid-${id}`,
    providerCode: 'fake',
    providerAccount: '1',
    kind: Kind.PAYMENT,
    decision: Decision.APPLIED,
    resolution: null,
    parentUid: null,
    reason: null,
    amount: amount(100),
    ...overrides,
  }) as ProviderTransaction;

const outside = (id: string, value: number, parent = 'paid') =>
  row(id, {
    kind: Kind.REFUND,
    decision: Decision.RECORDED,
    parentUid: `uid-${parent}`,
    amount: amount(value),
  });

const refund = (value: number, overrides: Partial<PaymentRefund> = {}) =>
  ({
    transactionId: 'paid',
    refundTransactionId: null,
    state: PaymentRefundState.SUCCEEDED,
    amount: amount(value),
    ...overrides,
  }) as PaymentRefund;

const payment = (
  transactions: ProviderTransaction[],
  refunds: PaymentRefund[] = [],
  overrides: Partial<PaymentWithMoney> = {},
) =>
  ({
    status: SubscriptionPaymentStatus.PAID,
    source: PaymentSource.ONLINE,
    amount: amount(100),
    transactions,
    refunds,
    ...overrides,
  }) as PaymentWithMoney;

const numbers = (value: PaymentWithMoney) => {
  const { refunded, rest } = PaymentMoneyCalculator.of(value);
  return [refunded.toNumber(), rest.toNumber()];
};

describe('PaymentMoneyCalculator', () => {
  it('a refund and its movement are the same money', () => {
    const moved = payment(
      [row('paid', {}), outside('back', 30)],
      [refund(30, { refundTransactionId: 'back' })],
    );
    expect(numbers(moved)).toEqual([30, 70]);
    expect(PaymentMoneyCalculator.unresolved(moved)).toEqual([]);
  });

  it('a refund on its way holds its money, a declined one does not', () => {
    const { PENDING, DECLINED } = PaymentRefundState;
    const paid = [row('paid', {})];
    expect(numbers(payment(paid, [refund(30, { state: PENDING })]))).toEqual([
      0, 70,
    ]);
    expect(numbers(payment(paid, [refund(30, { state: DECLINED })]))).toEqual([
      0, 100,
    ]);
  });

  it('money that went back past us waits for a decision', () => {
    const value = payment([row('paid', {}), outside('back', 100)]);
    expect(numbers(value)).toEqual([100, 0]);
    expect(
      PaymentMoneyCalculator.unresolved(value).map(({ id }) => id),
    ).toEqual(['back']);
    expect(PaymentMoneyCalculator.actions(value)).toEqual([]);
  });

  it('the second money is not of the first', () => {
    const second = row('second', {
      decision: Decision.NOT_APPLIED,
      reason: NotAppliedReason.SECOND_PAYMENT,
    });
    const value = payment(
      [row('paid', {}), second],
      [refund(100, { transactionId: 'second' })],
    );
    expect(numbers(value)).toEqual([0, 100]);
    expect(PaymentMoneyCalculator.returned(value).toNumber()).toBe(0);
    expect(
      PaymentMoneyCalculator.ofTransaction(value, second).rest.toNumber(),
    ).toBe(0);
  });

  it('of a payment that bought nothing the client got back what came', () => {
    const value = payment(
      [row('held', { decision: Decision.NOT_APPLIED })],
      [refund(100, { transactionId: 'held' })],
      { status: SubscriptionPaymentStatus.CANCELED },
    );
    expect(PaymentMoneyCalculator.returned(value).toNumber()).toBe(100);
  });

  it('names the card that has bought it, else the last one that came', () => {
    const [first, second] = ['1111', '2222'].map((cardLast4, index) =>
      row(`card-${index}`, { cardBrand: 'visa', cardLast4 }),
    );
    const held = { decision: Decision.NOT_APPLIED };
    expect(
      PaymentMoneyCalculator.card(payment([first, { ...second, ...held }])),
    ).toEqual({ brand: 'visa', last4: '1111' });
    expect(
      PaymentMoneyCalculator.card(
        payment([
          { ...first, ...held },
          { ...second, ...held },
          outside('back', 1),
        ]),
      )?.last4,
    ).toBe('2222');
    expect(PaymentMoneyCalculator.card(payment([]))).toBeNull();
  });

  it('offers what can be done', () => {
    const { REFUND, RECORD_REFUND } = PaymentAction;
    expect(PaymentMoneyCalculator.actions(payment([row('paid', {})]))).toEqual([
      REFUND,
      RECORD_REFUND,
    ]);
    const byHand = { source: PaymentSource.MANUAL };
    expect(PaymentMoneyCalculator.actions(payment([], [], byHand))).toEqual([
      REFUND,
    ]);
    const gift = { source: PaymentSource.GIFT };
    expect(PaymentMoneyCalculator.actions(payment([], [], gift))).toEqual([]);
  });
});

describe('moneyActions', () => {
  const { REFUND, APPLY, RECORD, CLOSE } = MoneyAction;
  const held = (reason: NotAppliedReason) => ({
    kind: Kind.PAYMENT,
    reason,
    parentUid: null,
  });
  const back = (kind: Kind, parentUid: string) => ({
    kind,
    reason: null,
    parentUid,
  });

  it.each([
    [held(NotAppliedReason.SUPERSEDED), false, [REFUND, APPLY, CLOSE]],
    [held(NotAppliedReason.SUPERSEDED), true, [REFUND, CLOSE]],
    [held(NotAppliedReason.SECOND_PAYMENT), true, [REFUND, CLOSE]],
    [held(NotAppliedReason.MISMATCH), false, [REFUND, CLOSE]],
    [held(NotAppliedReason.BRAND_DELETED), false, [REFUND, CLOSE]],
    [back(Kind.CHARGEBACK, 'applied'), true, [RECORD, CLOSE]],
    [back(Kind.CHARGEBACK, 'second'), true, [CLOSE]],
    [back(Kind.REFUND, 'second'), false, [CLOSE]],
  ])('%o, paid: %s', (money, isPaid, actions) => {
    const appliedUid = isPaid ? 'applied' : null;
    expect(moneyActions(money, { isPaid, appliedUid })).toEqual(actions);
  });
});
