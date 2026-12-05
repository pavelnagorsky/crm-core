import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { thrown } from '../../loyalty-certificates/testing/thrown.js';
import { AbonementRefundMethod } from '../enums/abonement-refund-method.enum.js';
import {
  assertRefundMethod,
  assertRefundWithinPrice,
  refundAmounts,
  refundRequestHash,
} from './abonement-refund.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('refundAmounts', () => {
  it('450 for 10 visits at 45, 7 used at a regular 50: 135.00 and 100.00', () => {
    const used = Array.from({ length: 7 }, () => ({
      visits: 1,
      value: d('45.00'),
      regularPrice: d('50.00'),
    }));
    const result = refundAmounts(d('450.00'), used);
    expect(result.usedVisits).toBe(7);
    expect(result.byAbonementPrice.toFixed(2)).toBe('135.00');
    expect(result.byRegularPrice.toFixed(2)).toBe('100.00');
    expect(result.regularVisitPrice?.toFixed(2)).toBe('50.00');
  });

  it('a manual write-off counts at its visit price; never below 0', () => {
    const result = refundAmounts(d('100.00'), [
      { visits: 2, value: d('66.66'), regularPrice: d('33.33') },
      { visits: 1, value: d('33.34'), regularPrice: d('80.00') },
    ]);
    expect(result.usedVisits).toBe(3);
    expect(result.byAbonementPrice.toFixed(2)).toBe('0.00');
    expect(result.byRegularPrice.toFixed(2)).toBe('0.00');
  });

  it('nothing used: the whole price, no average', () => {
    const result = refundAmounts(d('450.00'), []);
    expect(result.byAbonementPrice.toFixed(2)).toBe('450.00');
    expect(result.byRegularPrice.toFixed(2)).toBe('450.00');
    expect(result.regularVisitPrice).toBeNull();
  });
});

describe('refund checks', () => {
  it('409 ABONEMENT_REFUND_EXCEEDS_PRICE above the price', () => {
    const error = thrown(() => assertRefundWithinPrice(d('450.01'), d('450.00')));
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.errorCode).toBe(ErrorCode.ABONEMENT_REFUND_EXCEEDS_PRICE.code);
    expect(() => assertRefundWithinPrice(d('450.00'), d('450.00'))).not.toThrow();
  });

  it('the method is required only with payment tracking and money back', () => {
    expect(() => assertRefundMethod(AbonementRefundMethod.CASH, true, d('10'))).not.toThrow();
    expect(() => assertRefundMethod(null, false, d('10'))).not.toThrow();
    expect(() => assertRefundMethod(null, true, d('0'))).not.toThrow();
    expect(thrown(() => assertRefundMethod(null, true, d('10'))).getStatus()).toBe(400);
    expect(
      thrown(() => assertRefundMethod(AbonementRefundMethod.CARD, false, d('10'))).getStatus(),
    ).toBe(400);
    expect(
      thrown(() => assertRefundMethod(AbonementRefundMethod.CARD, true, d('0'))).getStatus(),
    ).toBe(400);
  });

  it('the request hash follows the request', () => {
    const base = { accountId: 'a1', reason: 'r', amount: d('10'), method: null, occurredAt: null };
    expect(refundRequestHash(base)).toBe(refundRequestHash({ ...base, reason: ' r ' }));
    expect(refundRequestHash(base)).not.toBe(refundRequestHash({ ...base, amount: d('11') }));
  });
});
