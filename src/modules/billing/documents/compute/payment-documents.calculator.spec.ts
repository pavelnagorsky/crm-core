import {
  PaymentDocumentKind,
  PaymentRefundState,
  PaymentSource,
  Prisma,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentDocumentsCalculator } from './payment-documents.calculator.js';

const START = new Date('2027-01-09T21:00:00Z');
const END = new Date('2027-02-09T21:00:00Z');
const BEFORE = new Date('2027-02-09T20:59:59Z');

const payment = (over: object = {}) =>
  ({
    id: 'pay-1',
    number: 123,
    status: SubscriptionPaymentStatus.PAID,
    source: PaymentSource.ONLINE,
    purpose: SubscriptionPaymentPurpose.PLAN,
    amount: new Prisma.Decimal(45),
    paidAt: new Date('2027-01-05T10:00:00Z'),
    periodStart: START,
    periodEnd: END,
    refunds: [],
    transactions: [],
    periods: [{ startsAt: START, endsAt: END }],
    addonPeriods: [],
    documents: [],
    ...over,
  }) as unknown as PaymentWithMoney;

const refund = (over: object = {}) => ({
  id: 'refund-1',
  state: PaymentRefundState.SUCCEEDED,
  reason: 'REMAINDER',
  access: 'KEEP',
  amount: new Prisma.Decimal(20),
  finishedAt: new Date('2027-01-20T10:00:00Z'),
  transactionId: null,
  refundTransactionId: null,
  ...over,
});

const numbers = (item: PaymentWithMoney, now: Date) =>
  PaymentDocumentsCalculator.list(item, now).map(
    ({ kind, number }) => `${kind} ${number}`,
  );

describe('PaymentDocumentsCalculator', () => {
  it('a paid one: the confirmation at once, the act when the period is over', () => {
    expect(numbers(payment(), BEFORE)).toEqual(['CONFIRMATION KL-000123']);
    expect(numbers(payment(), END)).toEqual([
      'CONFIRMATION KL-000123',
      'ACT KL-000123-А',
    ]);
    expect(PaymentDocumentsCalculator.list(payment(), END)[1].issuedAt).toEqual(
      END,
    );
  });

  it.each([
    ['not paid', { status: SubscriptionPaymentStatus.PENDING }],
    ['a gift', { source: PaymentSource.GIFT }],
  ])('%s: nothing', (_, over) => {
    expect(numbers(payment(over), END)).toEqual([]);
  });

  it('a service of ours has no act: it has no term', () => {
    expect(
      numbers(
        payment({ purpose: SubscriptionPaymentPurpose.OTHER, periods: [] }),
        END,
      ),
    ).toEqual(['CONFIRMATION KL-000123']);
  });

  it('refunded in part: the act of what was served, each refund with its number', () => {
    const cut = new Date('2027-01-19T21:00:00Z');
    const item = payment({
      periods: [{ startsAt: START, endsAt: cut }],
      refunds: [
        refund(),
        refund({ id: 'refund-2', state: PaymentRefundState.DECLINED }),
        refund({ id: 'refund-3', amount: new Prisma.Decimal(5) }),
      ],
    });
    expect(numbers(item, cut)).toEqual([
      'CONFIRMATION KL-000123',
      'ACT KL-000123-А',
      'REFUND KL-000123-В1',
      'REFUND KL-000123-В3',
    ]);
  });

  it('a refund has taken everything away, a part of the money was kept: no act', () => {
    const item = payment({
      periods: [],
      refunds: [refund({ access: 'REMOVE' })],
    });
    expect(PaymentDocumentsCalculator.term(item)).toBeNull();
    expect(numbers(item, END)).not.toContain('ACT KL-000123-А');
    // The same months were never its own: a goodwill refund leaves them.
    expect(
      numbers(payment({ periods: [], refunds: [refund()] }), END),
    ).toContain('ACT KL-000123-А');
  });

  it('an act that was made stays when all the money goes back later', () => {
    const createdAt = new Date('2027-02-10T07:00:00Z');
    const item = payment({
      periods: [],
      documents: [{ kind: PaymentDocumentKind.ACT, createdAt }],
      refunds: [refund({ amount: new Prisma.Decimal(45), access: 'REMOVE' })],
    });
    expect(PaymentDocumentsCalculator.list(item, END)[1]).toMatchObject({
      kind: PaymentDocumentKind.ACT,
      issuedAt: createdAt,
    });
  });

  it('test money that has bought nothing has no papers', () => {
    const money = {
      id: 't-1',
      kind: 'PAYMENT',
      isTest: true,
      decision: 'NOT_APPLIED',
      receiptUrl: 'https://x',
      occurredAt: START,
    };
    const item = (decision: string) =>
      payment({
        status: SubscriptionPaymentStatus.CANCELED,
        transactions: [{ ...money, decision }],
        refunds: [refund({ transactionId: 't-1' })],
      });
    expect(numbers(item('NOT_APPLIED'), END)).toEqual([]);
    expect(numbers(item('APPLIED'), END)).toEqual([
      'REFUND KL-000123-В1',
      'RECEIPT KL-000123',
    ]);
  });

  it('no act of money that has gone back or is on its way', () => {
    const whole = refund({ amount: new Prisma.Decimal(45) });
    expect(numbers(payment({ refunds: [whole] }), END)).toEqual([
      'CONFIRMATION KL-000123',
      'REFUND KL-000123-В1',
    ]);
    expect(
      numbers(
        payment({ refunds: [refund({ state: PaymentRefundState.PENDING })] }),
        END,
      ),
    ).toEqual(['CONFIRMATION KL-000123']);
  });

  it('the term is what the money has bought now, not what was planned', () => {
    const moved = [
      { startsAt: new Date('2026-12-20T21:00:00Z'), endsAt: START },
      { startsAt: START, endsAt: BEFORE },
    ];
    expect(
      PaymentDocumentsCalculator.term(payment({ periods: moved })),
    ).toEqual({ startsAt: moved[0].startsAt, endsAt: BEFORE });
    expect(PaymentDocumentsCalculator.term(payment({ periods: [] }))).toEqual({
      startsAt: START,
      endsAt: END,
    });
  });

  it('a receipt of every movement that has one', () => {
    const occurredAt = new Date('2027-01-05T10:00:00Z');
    const movement = { decision: 'APPLIED', kind: 'PAYMENT', occurredAt };
    expect(
      PaymentDocumentsCalculator.list(
        payment({
          status: SubscriptionPaymentStatus.CANCELED,
          transactions: [
            { ...movement, id: 't-1', receiptUrl: 'https://x' },
            { ...movement, id: 't-2', receiptUrl: null },
          ],
        }),
        END,
      ),
    ).toEqual([
      {
        kind: PaymentDocumentKind.RECEIPT,
        subjectId: 't-1',
        number: 'KL-000123',
        issuedAt: occurredAt,
      },
    ]);
  });
});
