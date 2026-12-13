import { HttpStatus } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { thrownAppException } from '../testing/thrown-app-exception.js';
import {
  assertPaymentSplit,
  planPaymentParts,
  requiredPaymentAmount,
  resolvePaymentParts,
} from './payment-parts.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('assertPaymentSplit', () => {
  it.each([
    [{ method: PaymentInputMethod.CASH }],
    [{ method: PaymentInputMethod.CARD, cashAmount: null, cardAmount: null }],
    [
      {
        method: PaymentInputMethod.MIXED,
        cashAmount: '0.01',
        cardAmount: '10.00',
      },
    ],
  ])('accepts %o', (split) => {
    expect(() => assertPaymentSplit(split)).not.toThrow();
  });

  it.each([
    [{ method: PaymentInputMethod.CASH, cashAmount: '10.00' }],
    [{ method: PaymentInputMethod.CARD, cardAmount: '10.00' }],
    [{ method: PaymentInputMethod.MIXED, cashAmount: '10.00' }],
    [{ method: PaymentInputMethod.MIXED, cardAmount: '10.00' }],
    [
      {
        method: PaymentInputMethod.MIXED,
        cashAmount: '0.00',
        cardAmount: '10.00',
      },
    ],
    [
      {
        method: PaymentInputMethod.MIXED,
        cashAmount: '10.00',
        cardAmount: '0.00',
      },
    ],
  ])('rejects %o with PAYMENT_SPLIT_INVALID', (split) => {
    expect(() => assertPaymentSplit(split)).toThrow(
      expect.objectContaining({
        errorCode: 'PAYMENT_SPLIT_INVALID',
        status: 400,
      }),
    );
  });
});

describe('resolvePaymentParts', () => {
  it('saves a single method as a snapshot of the required amount', () => {
    expect(
      resolvePaymentParts(
        { method: PaymentInputMethod.CARD },
        d('3000.00'),
        d('3000.00'),
      ),
    ).toEqual([{ method: PaymentMethod.CARD, amount: d('3000.00') }]);
  });

  it('splits a mixed payment into cash and card records', () => {
    const parts = resolvePaymentParts(
      {
        method: PaymentInputMethod.MIXED,
        cashAmount: '1000.00',
        cardAmount: '2000.00',
      },
      d('3000'),
      d('3000'),
    );
    expect(parts.map((part) => [part.method, part.amount.toFixed(2)])).toEqual([
      [PaymentMethod.CASH, '1000.00'],
      [PaymentMethod.CARD, '2000.00'],
    ]);
  });

  it('answers a mismatch with both amounts', () => {
    expect(() =>
      resolvePaymentParts(
        {
          method: PaymentInputMethod.MIXED,
          cashAmount: '1000.00',
          cardAmount: '1999.99',
        },
        d('3500'),
        d('3000'),
      ),
    ).toThrow(
      expect.objectContaining({
        errorCode: 'PAYMENT_AMOUNT_MISMATCH',
        status: 409,
        payload: { amountDue: '3000.00', requiredAmount: '3500.00' },
      }),
    );
  });

  it('checks the split shape before the amounts', () => {
    expect(() =>
      resolvePaymentParts(
        { method: PaymentInputMethod.CASH, cashAmount: '3000.00' },
        d('3000'),
        d('3000'),
      ),
    ).toThrow(expect.objectContaining({ errorCode: 'PAYMENT_SPLIT_INVALID' }));
  });
});

describe('requiredPaymentAmount', () => {
  it('adds active refunds to the amount due', () => {
    expect(
      requiredPaymentAmount(d('1500'), { refundedAmount: d('500') }).toFixed(2),
    ).toBe('2000.00');
  });

  it('answers 409 PAYMENT_NOTHING_DUE when nothing is due', () => {
    const error = thrownAppException(() =>
      requiredPaymentAmount(d('0'), { refundedAmount: d('0') }),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_NOTHING_DUE.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
  });
});

describe('planPaymentParts', () => {
  const part = (accountId: string, amount: string) => ({
    accountId,
    amount: d(amount),
  });
  const request = (
    method: PaymentInputMethod | null,
    certificates: ReturnType<typeof part>[],
    split: { cashAmount?: string; cardAmount?: string; bonus?: string } = {},
  ) => ({
    method,
    cashAmount: split.cashAmount ?? null,
    cardAmount: split.cardAmount ?? null,
    certificates,
    bonus: split.bonus ? d(split.bonus) : null,
  });
  const money = (plan: ReturnType<typeof planPaymentParts>) =>
    plan.money.map((item) => [item.method, item.amount.toFixed(2)]);

  it('bonuses come off the remainder after the certificates', () => {
    const plan = planPaymentParts(
      request(PaymentInputMethod.CARD, [part('a', '30')], { bonus: '20' }),
      d('100'),
      d('100'),
    );
    expect(plan.bonus?.toFixed(0)).toBe('20');
    expect(money(plan)).toEqual([[PaymentMethod.CARD, '50.00']]);
  });

  it('bonuses alone without a method leave the remainder unmarked', () => {
    const plan = planPaymentParts(request(null, [], { bonus: '20' }), d('100'), d('100'));
    expect(plan).toMatchObject({ certificates: [], money: [] });
    expect(plan.bonus?.toFixed(0)).toBe('20');
  });

  it('certificates and bonuses above the amount due: CERTIFICATE_AMOUNT_EXCEEDS_DUE', () => {
    expect(
      thrownAppException(() =>
        planPaymentParts(request(null, [part('a', '90')], { bonus: '20' }), d('100'), d('100')),
      ),
    ).toMatchObject({ errorCode: 'CERTIFICATE_AMOUNT_EXCEEDS_DUE' });
  });

  it('leaves the remainder after the certificates to the method', () => {
    const plan = planPaymentParts(
      request(PaymentInputMethod.CASH, [part('a', '300'), part('b', '200')]),
      d('1500'),
      d('1500'),
    );
    expect(plan.certificates).toHaveLength(2);
    expect(money(plan)).toEqual([[PaymentMethod.CASH, '1000.00']]);
  });

  it('splits a MIXED remainder exactly', () => {
    const plan = planPaymentParts(
      request(PaymentInputMethod.MIXED, [part('a', '500')], {
        cashAmount: '400',
        cardAmount: '600',
      }),
      d('1500'),
      d('1500'),
    );
    expect(money(plan)).toEqual([
      [PaymentMethod.CASH, '400.00'],
      [PaymentMethod.CARD, '600.00'],
    ]);
  });

  it('counts active refunds in what the payment covers', () => {
    const plan = planPaymentParts(
      request(PaymentInputMethod.CARD, [part('a', '500')]),
      d('2000'),
      d('1500'),
    );
    expect(money(plan)).toEqual([[PaymentMethod.CARD, '1500.00']]);
  });

  it('refuses certificates over the remainder: 409 CERTIFICATE_AMOUNT_EXCEEDS_DUE', () => {
    const error = thrownAppException(() =>
      planPaymentParts(request(null, [part('a', '1500.01')]), d('1500'), d('1500')),
    );
    expect(error.errorCode).toBe(ErrorCode.CERTIFICATE_AMOUNT_EXCEEDS_DUE.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.payload).toEqual({ requiredAmount: '1500.00' });
  });

  it('takes no method when certificates cover everything', () => {
    expect(
      money(planPaymentParts(request(null, [part('a', '1500')]), d('1500'), d('1500'))),
    ).toEqual([]);
    const error = thrownAppException(() =>
      planPaymentParts(
        request(PaymentInputMethod.CASH, [part('a', '1500')]),
        d('1500'),
        d('1500'),
      ),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_SPLIT_INVALID.code);
  });

  it('leaves the remainder unmarked when certificates come without a method', () => {
    const plan = planPaymentParts(
      request(null, [part('a', '500')]),
      d('1500'),
      d('1500'),
    );
    expect(plan.certificates).toHaveLength(1);
    expect(plan.money).toEqual([]);
  });

  it('refuses neither a method nor certificates: 400 PAYMENT_SPLIT_INVALID', () => {
    const error = thrownAppException(() =>
      planPaymentParts(request(null, []), d('1500'), d('1500')),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_SPLIT_INVALID.code);
    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('checks a MIXED split against the remainder: 409 PAYMENT_AMOUNT_MISMATCH', () => {
    const error = thrownAppException(() =>
      planPaymentParts(
        request(PaymentInputMethod.MIXED, [part('a', '500')], {
          cashAmount: '500',
          cardAmount: '1000',
        }),
        d('1500'),
        d('1500'),
      ),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_AMOUNT_MISMATCH.code);
    expect(error.payload).toEqual({ amountDue: '1500.00', requiredAmount: '1000.00' });
  });
});
