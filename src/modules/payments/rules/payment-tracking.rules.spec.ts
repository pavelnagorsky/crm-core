import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentTrackingMode } from '../../location/enums/payment-tracking-mode.enum.js';
import { thrownAppException } from '../testing/thrown-app-exception.js';
import {
  assertPaymentAllowedByTracking,
  assertPaymentTrackingEnabled,
  isPaymentTracked,
} from './payment-tracking.rules.js';

const since = new Date('2026-11-21T09:30:00.000Z');
const manual = { mode: PaymentTrackingMode.MANUAL, since };
const disabled = { mode: PaymentTrackingMode.DISABLED, since };

describe('isPaymentTracked', () => {
  it.each([
    ['before', new Date(since.getTime() - 1), false],
    ['exactly at', since, true],
    ['after', new Date(since.getTime() + 1), true],
  ])('MANUAL: a moment %s the start is tracked: %s', (_, at, expected) => {
    expect(isPaymentTracked(manual, at)).toBe(expected);
  });

  it('DISABLED tracks nothing', () => {
    expect(isPaymentTracked(disabled, since)).toBe(false);
    expect(isPaymentTracked(disabled, new Date(since.getTime() + 1))).toBe(
      false,
    );
  });
});

describe('assertPaymentTrackingEnabled', () => {
  it('passes for MANUAL', () => {
    expect(() => assertPaymentTrackingEnabled(manual)).not.toThrow();
  });

  it('refuses DISABLED with 409 PAYMENT_TRACKING_DISABLED', () => {
    const error = thrownAppException(() =>
      assertPaymentTrackingEnabled(disabled),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_TRACKING_DISABLED.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
  });
});

describe('assertPaymentAllowedByTracking', () => {
  const certificates = [{ accountId: 'acc-a', amount: new Prisma.Decimal('100') }];
  const request = (overrides: Partial<Parameters<typeof assertPaymentAllowedByTracking>[1]> = {}) => ({
    method: null,
    cashAmount: null,
    cardAmount: null,
    expectedAmount: null,
    certificates,
    ...overrides,
  });

  it('lets everything through while money is tracked', () => {
    expect(() =>
      assertPaymentAllowedByTracking(manual, request({ method: PaymentInputMethod.CASH, certificates: [] })),
    ).not.toThrow();
  });

  it('lets certificates alone through when tracking is off', () => {
    expect(() => assertPaymentAllowedByTracking(disabled, request())).not.toThrow();
  });

  it('refuses a payment without certificates when tracking is off: 409', () => {
    const error = thrownAppException(() =>
      assertPaymentAllowedByTracking(disabled, request({ method: PaymentInputMethod.CASH, certificates: [] })),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_TRACKING_DISABLED.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it.each([
    ['a method', { method: PaymentInputMethod.CARD }],
    ['expectedAmount', { expectedAmount: new Prisma.Decimal('100') }],
  ])('refuses certificates with %s when tracking is off: 400', (_, overrides) => {
    const error = thrownAppException(() =>
      assertPaymentAllowedByTracking(disabled, request(overrides)),
    );
    expect(error.errorCode).toBe(ErrorCode.PAYMENT_SPLIT_INVALID.code);
  });
});
