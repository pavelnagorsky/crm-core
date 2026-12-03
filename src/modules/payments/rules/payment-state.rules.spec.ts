import { HttpStatus } from '@nestjs/common';
import { PaymentMethod, PaymentType, Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';
import { thrownAppException } from '../testing/thrown-app-exception.js';
import {
  activePaymentOperationId,
  assertRefundAccount,
  assertRefundWithinLimit,
  paymentStatus,
  paymentStatusOf,
  paymentTotals,
  refundLimit,
} from './payment-state.rules.js';

const d = (value: string | number) => new Prisma.Decimal(value);

function record(
  type: PaymentType,
  method: PaymentMethod,
  amount: string,
  voidedAt: Date | null = null,
) {
  return { type, method, amount: d(amount), voidedAt };
}

describe('paymentTotals', () => {
  it('sums active payments minus refunds, overall and by method', () => {
    const totals = paymentTotals([
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '1000.00'),
      record(PaymentType.PAYMENT, PaymentMethod.CARD, '2000.00'),
      record(PaymentType.REFUND, PaymentMethod.CARD, '500.00'),
    ]);
    expect(totals.cashAmount.toFixed(2)).toBe('1000.00');
    expect(totals.cardAmount.toFixed(2)).toBe('1500.00');
    expect(totals.paidAmount.toFixed(2)).toBe('2500.00');
    expect(totals.refundedAmount.toFixed(2)).toBe('500.00');
    expect(totals.hasRecords).toBe(true);
  });

  it('skips voided records', () => {
    const totals = paymentTotals([
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '1000.00', new Date()),
      record(PaymentType.PAYMENT, PaymentMethod.CARD, '1000.00'),
    ]);
    expect(totals.paidAmount.toFixed(2)).toBe('1000.00');
    expect(totals.cashAmount.toFixed(2)).toBe('0.00');
  });

  it('has no records when everything is voided', () => {
    const totals = paymentTotals([
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '10.00', new Date()),
    ]);
    expect(totals.hasRecords).toBe(false);
    expect(totals.paidAmount.toFixed(2)).toBe('0.00');
  });

  it('lets a refund by another method drive one method negative', () => {
    const totals = paymentTotals([
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '100.00'),
      record(PaymentType.REFUND, PaymentMethod.CARD, '40.00'),
    ]);
    expect(totals.cardAmount.toFixed(2)).toBe('-40.00');
    expect(totals.paidAmount.toFixed(2)).toBe('60.00');
  });
});

describe('paymentStatus', () => {
  const none = {
    paidAmount: d(0),
    cashAmount: d(0),
    cardAmount: d(0),
    hasRecords: false,
  };
  /** Records paying `amount` in cash. */
  const cash = (amount: string | number) => ({
    paidAmount: d(amount),
    cashAmount: d(amount),
    cardAmount: d(0),
    hasRecords: true,
  });
  /** Records paying `amount` by certificates only. */
  const certificates = (amount: string | number) => ({
    paidAmount: d(amount),
    cashAmount: d(0),
    cardAmount: d(0),
    hasRecords: true,
  });

  it.each([true, false])(
    'is NOT_REQUIRED without records and nothing due (tracked: %s)',
    (tracked) => {
      expect(paymentStatus(d(0), none, tracked)).toBe(
        PaymentStatus.NOT_REQUIRED,
      );
    },
  );

  it('is NOT_SPECIFIED without records, something due and tracked', () => {
    expect(paymentStatus(d('0.01'), none, true)).toBe(
      PaymentStatus.NOT_SPECIFIED,
    );
  });

  it('is NOT_TRACKED without records, something due and not tracked', () => {
    expect(paymentStatus(d('0.01'), none, false)).toBe(
      PaymentStatus.NOT_TRACKED,
    );
  });

  it.each([true, false])(
    'is PAID when the paid amount equals the amount due (tracked: %s)',
    (tracked) => {
      expect(
        paymentStatus(
          d('3000'),
          cash('3000.00'),
          tracked,
        ),
      ).toBe(PaymentStatus.PAID);
    },
  );

  it('is PAID for a settled visit: paid and fully refunded, nothing due', () => {
    expect(
      paymentStatus(d(0), cash(0), true),
    ).toBe(PaymentStatus.PAID);
  });

  it.each([true, false])(
    'is UNDERPAID when less is paid (tracked: %s)',
    (tracked) => {
      expect(
        paymentStatus(
          d('3000'),
          cash('2999.99'),
          tracked,
        ),
      ).toBe(PaymentStatus.UNDERPAID);
    },
  );

  it.each([true, false])(
    'is OVERPAID when more is paid, for example a cancelled paid visit (tracked: %s)',
    (tracked) => {
      expect(
        paymentStatus(d(0), cash('3000'), tracked),
      ).toBe(PaymentStatus.OVERPAID);
    },
  );

  it('stays NOT_TRACKED for certificate records without tracking', () => {
    expect(paymentStatus(d('100'), certificates('40'), false)).toBe(
      PaymentStatus.NOT_TRACKED,
    );
    expect(paymentStatus(d('100'), certificates('100'), false)).toBe(
      PaymentStatus.NOT_TRACKED,
    );
  });

  it('is NOT_REQUIRED for certificate records without tracking and nothing due', () => {
    expect(paymentStatus(d(0), certificates('40'), false)).toBe(
      PaymentStatus.NOT_REQUIRED,
    );
  });

  it('counts certificate records when tracked', () => {
    expect(paymentStatus(d('100'), certificates('40'), true)).toBe(
      PaymentStatus.UNDERPAID,
    );
    expect(paymentStatus(d('100'), certificates('100'), true)).toBe(
      PaymentStatus.PAID,
    );
  });
});

describe('paymentStatusOf', () => {
  it('treats missing totals as nothing recorded', () => {
    expect(paymentStatusOf(d('1500'), null, true)).toBe(
      PaymentStatus.NOT_SPECIFIED,
    );
    expect(paymentStatusOf(d('1500'), undefined, false)).toBe(
      PaymentStatus.NOT_TRACKED,
    );
  });

  it('shows records whether tracked or not', () => {
    const totals = {
      paidAmount: d('1500'),
      cashAmount: d(0),
      cardAmount: d('1500'),
      hasRecords: true,
    };
    expect(paymentStatusOf(d('1500'), totals, false)).toBe(PaymentStatus.PAID);
  });
});

describe('refundLimit', () => {
  it('limits a refund to what its method brought in', () => {
    const records = [record(PaymentType.PAYMENT, PaymentMethod.CARD, '1000.00')];
    expect(refundLimit(records, PaymentMethod.CASH).toFixed(2)).toBe('0.00');
    expect(refundLimit(records, PaymentMethod.CARD).toFixed(2)).toBe('1000.00');
  });

  it('subtracts earlier refunds of the method', () => {
    const records = [
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '400.00'),
      record(PaymentType.PAYMENT, PaymentMethod.CARD, '600.00'),
      record(PaymentType.REFUND, PaymentMethod.CASH, '150.00'),
    ];
    expect(refundLimit(records, PaymentMethod.CASH).toFixed(2)).toBe('250.00');
    expect(refundLimit(records, PaymentMethod.CARD).toFixed(2)).toBe('600.00');
  });

  it('never exceeds the paid amount and never goes below 0', () => {
    // Legacy data: a card refund over a cash payment left card negative.
    const records = [
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '100.00'),
      record(PaymentType.REFUND, PaymentMethod.CARD, '40.00'),
    ];
    expect(refundLimit(records, PaymentMethod.CASH).toFixed(2)).toBe('60.00');
    expect(refundLimit(records, PaymentMethod.CARD).toFixed(2)).toBe('0.00');
  });

  it('limits a certificate refund to that certificate net of its refunds', () => {
    const records = [
      { ...record(PaymentType.PAYMENT, PaymentMethod.CERTIFICATE, '300.00'), accountId: 'a' },
      { ...record(PaymentType.PAYMENT, PaymentMethod.CERTIFICATE, '200.00'), accountId: 'b' },
      { ...record(PaymentType.REFUND, PaymentMethod.CERTIFICATE, '50.00'), accountId: 'a' },
      record(PaymentType.PAYMENT, PaymentMethod.CASH, '100.00'),
    ];
    expect(refundLimit(records, PaymentMethod.CERTIFICATE, 'a').toFixed(2)).toBe('250.00');
    expect(refundLimit(records, PaymentMethod.CERTIFICATE, 'b').toFixed(2)).toBe('200.00');
    expect(refundLimit(records, PaymentMethod.CERTIFICATE, 'c').toFixed(2)).toBe('0.00');
    expect(refundLimit(records, PaymentMethod.CERTIFICATE).toFixed(2)).toBe('0.00');
  });
});

describe('assertRefundAccount', () => {
  it('requires accountId exactly for a certificate refund', () => {
    expect(() => assertRefundAccount(PaymentMethod.CERTIFICATE, 'a')).not.toThrow();
    expect(() => assertRefundAccount(PaymentMethod.CASH, null)).not.toThrow();
    for (const [method, accountId] of [
      [PaymentMethod.CERTIFICATE, null],
      [PaymentMethod.CARD, 'a'],
    ] as const) {
      const error = thrownAppException(() => assertRefundAccount(method, accountId));
      expect(error.errorCode).toBe(ErrorCode.VALIDATION_ERROR.code);
      expect(error.payload).toEqual({ field: 'accountId' });
    }
  });
});

describe('assertRefundWithinLimit', () => {
  it('allows a refund up to the limit', () => {
    expect(() =>
      assertRefundWithinLimit(d('100'), d('100'), PaymentMethod.CASH),
    ).not.toThrow();
  });

  it.each([
    ['over the limit', '100.01'],
    ['zero', '0'],
  ])('refuses a refund %s: 409 with the limit and method', (_, amount) => {
    const error = thrownAppException(() =>
      assertRefundWithinLimit(d(amount), d('100'), PaymentMethod.CARD),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_REFUND_EXCEEDS_PAID.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.payload).toEqual({
      paidAmount: '100.00',
      method: PaymentMethod.CARD,
    });
  });
});

describe('activePaymentOperationId', () => {
  it('finds the operation of the active payment among refunds', () => {
    expect(
      activePaymentOperationId([
        { type: PaymentType.REFUND, operationId: 'op-refund' },
        { type: PaymentType.PAYMENT, operationId: 'op-paid' },
      ]),
    ).toBe('op-paid');
  });

  it('is null without a payment', () => {
    expect(
      activePaymentOperationId([
        { type: PaymentType.REFUND, operationId: 'op-refund' },
      ]),
    ).toBeNull();
  });
});
