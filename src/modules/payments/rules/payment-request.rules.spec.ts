import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { thrownAppException } from '../testing/thrown-app-exception.js';
import { paymentRequest } from './payment-request.rules.js';

describe('paymentRequest', () => {
  const at = new Date('2026-11-21T10:00:00.000Z');

  it('builds a plain request without expectations', () => {
    expect(paymentRequest({ method: PaymentInputMethod.CASH }, at)).toEqual({
      method: PaymentInputMethod.CASH,
      cashAmount: null,
      cardAmount: null,
      occurredAt: at,
      expectedAmount: null,
      expectNoPayment: false,
      certificates: [],
      bonus: null,
    });
  });

  it('carries whole bonuses; a fraction, zero or bonuses with expectedAmount are 400', () => {
    expect(paymentRequest({ bonus: 14 }, null).bonus?.toFixed(0)).toBe('14');
    for (const input of [
      { bonus: 1.5 },
      { bonus: 0 },
      { method: PaymentInputMethod.CARD, bonus: 3, expectedAmount: '10.00' },
    ])
      expect(() => paymentRequest(input, null)).toThrow();
  });

  it('carries the expectations of a one-click payment', () => {
    const request = paymentRequest(
      {
        method: PaymentInputMethod.CARD,
        expectedAmount: '1500.00',
        expectNoPayment: true,
      },
      null,
    );
    expect(request.expectedAmount?.toFixed(2)).toBe('1500.00');
    expect(request.expectNoPayment).toBe(true);
  });

  it('checks the split first', () => {
    const error = thrownAppException(() =>
      paymentRequest(
        { method: PaymentInputMethod.CARD, cashAmount: '10.00' },
        null,
      ),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_SPLIT_INVALID.code);
  });

  it('takes certificates with or without a method', () => {
    const request = paymentRequest(
      { certificates: [{ accountId: 'acc-a', amount: '400.00' }] },
      null,
    );
    expect(request.method).toBeNull();
    expect(request.certificates).toEqual([
      { accountId: 'acc-a', amount: expect.anything() },
    ]);
    expect(request.certificates[0].amount.toFixed(2)).toBe('400.00');
  });

  it.each([
    ['neither a method nor a certificate', {}],
    [
      'the same certificate twice',
      {
        method: PaymentInputMethod.CASH,
        certificates: [
          { accountId: 'acc-a', amount: '10.00' },
          { accountId: 'acc-a', amount: '20.00' },
        ],
      },
    ],
    [
      'a zero certificate amount',
      { certificates: [{ accountId: 'acc-a', amount: '0.00' }] },
    ],
    [
      'certificates with a one-click expectedAmount',
      {
        method: PaymentInputMethod.CARD,
        expectedAmount: '1500.00',
        certificates: [{ accountId: 'acc-a', amount: '10.00' }],
      },
    ],
  ])('refuses %s: 400 PAYMENT_SPLIT_INVALID', (_, input) => {
    const error = thrownAppException(() => paymentRequest(input, null));
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_SPLIT_INVALID.code);
  });
});
