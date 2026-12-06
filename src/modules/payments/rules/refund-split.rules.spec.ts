import { PaymentMethod, PaymentType, Prisma } from '@prisma/client';
import { refundSplit, untrackedRefundSplit } from './refund-split.rules.js';

const d = (value: string | number) => new Prisma.Decimal(value);

function record(
  type: PaymentType,
  method: PaymentMethod,
  amount: string,
  accountId: string | null = null,
  voidedAt: Date | null = null,
) {
  return { type, method, amount: d(amount), accountId, voidedAt };
}

const parts = (split: ReturnType<typeof refundSplit>) =>
  split.parts.map((part) => [part.method, part.accountId ?? null, part.amount.toFixed(2)]);

describe('refundSplit', () => {
  it('takes card first, then cash: 30 cash + 30 card, refund 50', () => {
    const split = refundSplit(
      [
        record(PaymentType.PAYMENT, PaymentMethod.CASH, '30.00'),
        record(PaymentType.PAYMENT, PaymentMethod.CARD, '30.00'),
      ],
      d('50'),
    );
    expect(parts(split)).toEqual([
      [PaymentMethod.CARD, null, '30.00'],
      [PaymentMethod.CASH, null, '20.00'],
    ]);
    expect(split.refundable.toFixed(2)).toBe('60.00');
  });

  it('gives the certificate part back to the certificate first', () => {
    const split = refundSplit(
      [
        record(PaymentType.PAYMENT, PaymentMethod.CERTIFICATE, '40.00', 'a'),
        record(PaymentType.PAYMENT, PaymentMethod.CASH, '20.00'),
      ],
      d('50'),
    );
    expect(parts(split)).toEqual([
      [PaymentMethod.CERTIFICATE, 'a', '40.00'],
      [PaymentMethod.CASH, null, '10.00'],
    ]);
  });

  it('counts earlier refunds and ignores voided records', () => {
    const split = refundSplit(
      [
        record(PaymentType.PAYMENT, PaymentMethod.CASH, '30.00'),
        record(PaymentType.PAYMENT, PaymentMethod.CARD, '30.00'),
        record(PaymentType.REFUND, PaymentMethod.CARD, '25.00'),
        record(PaymentType.PAYMENT, PaymentMethod.CARD, '100.00', null, new Date()),
      ],
      d('20'),
    );
    expect(parts(split)).toEqual([
      [PaymentMethod.CARD, null, '5.00'],
      [PaymentMethod.CASH, null, '15.00'],
    ]);
    expect(split.refundable.toFixed(2)).toBe('35.00');
  });

  it('covers at most what the marks brought; the rest is unmarked', () => {
    const split = refundSplit([record(PaymentType.PAYMENT, PaymentMethod.CASH, '10.00')], d('15'));
    expect(parts(split)).toEqual([[PaymentMethod.CASH, null, '10.00']]);
    expect(split.refundable.toFixed(2)).toBe('10.00');
    expect(split.unmarked.toFixed(2)).toBe('5.00');
  });

  it('half-marked: 30 card of 60, refund 50 - 30 card, 20 unmarked', () => {
    const split = refundSplit([record(PaymentType.PAYMENT, PaymentMethod.CARD, '30.00')], d('50'));
    expect(parts(split)).toEqual([[PaymentMethod.CARD, null, '30.00']]);
    expect(split.unmarked.toFixed(2)).toBe('20.00');
  });

  it('nothing unmarked when the marks cover it all', () => {
    const split = refundSplit([record(PaymentType.PAYMENT, PaymentMethod.CARD, '30.00')], d('20'));
    expect(split.unmarked.isZero()).toBe(true);
  });

  it('has no parts when nothing is recorded: all of it is unmarked', () => {
    const split = refundSplit([], d('15'));
    expect(split.parts).toEqual([]);
    expect(split.refundable.isZero()).toBe(true);
    expect(split.unmarked.toFixed(2)).toBe('15.00');
  });

  it('tracking off: only the certificate parts, nothing unmarked', () => {
    const split = untrackedRefundSplit(
      refundSplit(
        [
          record(PaymentType.PAYMENT, PaymentMethod.CERTIFICATE, '10.00', 'a'),
          record(PaymentType.PAYMENT, PaymentMethod.CASH, '10.00'),
        ],
        d('50'),
      ),
    );
    expect(parts(split)).toEqual([[PaymentMethod.CERTIFICATE, 'a', '10.00']]);
    expect(split.unmarked.isZero()).toBe(true);
  });
});
