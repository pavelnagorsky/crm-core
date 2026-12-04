import { PaymentMethod, PaymentType, Prisma } from '@prisma/client';
import { PaymentStatus } from '../enums/payment-status.enum.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { paymentTotals } from './payment-state.rules.js';
import { paymentSummary } from './payment-summary.rules.js';

const d = (value: string | number) => new Prisma.Decimal(value);

function journal(
  records: Array<{ type: PaymentType; method: PaymentMethod; amount: string }>,
): OrderPaymentTotals {
  const active = records.map((record) => ({
    ...record,
    amount: d(record.amount),
    voidedAt: null,
  }));
  return {
    orderId: 'order-1',
    ...paymentTotals(active),
    payment: {
      payments: active.filter((record) => record.type === PaymentType.PAYMENT),
    } as OrderPaymentTotals['payment'],
    refunds: [],
    certificateCodes: new Map(),
  };
}

describe('paymentSummary', () => {
  it('marks nothing when a tracked order has no records', () => {
    const summary = paymentSummary(d(120), null, true);
    expect(summary.status).toBe(PaymentStatus.NOT_SPECIFIED);
    expect(summary.paidAmount.toFixed(2)).toBe('0.00');
    expect(summary.methods).toEqual([]);
  });

  it('marks nothing when payment is not tracked or nothing is due', () => {
    expect(paymentSummary(d(120), null, false)).toMatchObject({
      status: PaymentStatus.NOT_TRACKED,
    });
    expect(paymentSummary(d(120), null, false).paidAmount.toFixed(2)).toBe('0.00');
    expect(paymentSummary(d(0), null, true).status).toBe(
      PaymentStatus.NOT_REQUIRED,
    );
  });

  it('sums the marks of an underpaid order and lists the methods, cash first', () => {
    const summary = paymentSummary(
      d(120),
      journal([
        {
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CARD,
          amount: '50.00',
        },
        {
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CASH,
          amount: '20.00',
        },
      ]),
      true,
    );
    expect(summary.status).toBe(PaymentStatus.UNDERPAID);
    expect(summary.paidAmount.toFixed(2)).toBe('70.00');
    expect(summary.methods).toEqual([PaymentMethod.CASH, PaymentMethod.CARD]);
  });

  it('sums the marks when paid in full or overpaid', () => {
    const paid = journal([
      {
        type: PaymentType.PAYMENT,
        method: PaymentMethod.CASH,
        amount: '120.00',
      },
    ]);
    expect(paymentSummary(d(120), paid, true)).toMatchObject({
      status: PaymentStatus.PAID,
    });
    expect(paymentSummary(d(100), paid, true).status).toBe(
      PaymentStatus.OVERPAID,
    );
    expect(paymentSummary(d(100), paid, true).paidAmount.toFixed(2)).toBe('120.00');
  });

  it('counts a refund against the paid amount', () => {
    const summary = paymentSummary(
      d(100),
      journal([
        {
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CASH,
          amount: '100.00',
        },
        {
          type: PaymentType.REFUND,
          method: PaymentMethod.CASH,
          amount: '30.00',
        },
      ]),
      true,
    );
    expect(summary.status).toBe(PaymentStatus.UNDERPAID);
    expect(summary.paidAmount.toFixed(2)).toBe('70.00');
  });

  it('stays NOT_TRACKED for certificates alone without tracking and still sums them', () => {
    const summary = paymentSummary(
      d(120),
      journal([
        {
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CERTIFICATE,
          amount: '50.00',
        },
      ]),
      false,
    );
    expect(summary.status).toBe(PaymentStatus.NOT_TRACKED);
    expect(summary.paidAmount.toFixed(2)).toBe('50.00');
    expect(summary.methods).toEqual([PaymentMethod.CERTIFICATE]);
  });
});
