import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  assertCertificatesOnlyTotal,
  withCertificatesInPriceChange,
} from './certificate-sale-total.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function thrown(action: () => void): AppException {
  try {
    action();
  } catch (error) {
    if (error instanceof AppException) return error;
  }
  throw new Error('no AppException');
}

describe('assertCertificatesOnlyTotal', () => {
  it('accepts the total of the nominals', () => {
    expect(() => assertCertificatesOnlyTotal(d('150'), d('150.00'))).not.toThrow();
  });

  it('answers 409 PRICE_CHANGED without products for another total', () => {
    const error = thrown(() => assertCertificatesOnlyTotal(d('100'), d('150')));
    expect(error.errorCode).toBe(ErrorCode.PRICE_CHANGED.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.payload).toEqual({
      expectedTotal: '100.00',
      total: '150.00',
      products: [],
      promoCode: null,
    });
  });
});

describe('withCertificatesInPriceChange', () => {
  const productsChanged = new AppException(
    ErrorCode.PRICE_CHANGED,
    HttpStatus.CONFLICT,
    { expectedTotal: '40.00', total: '45.00', products: [{ id: 'p' }], promoCode: 'X' },
  );

  it('adds the certificates to both totals of the products', () => {
    const error = withCertificatesInPriceChange(productsChanged, d('100')) as AppException;
    expect(error.errorCode).toBe(ErrorCode.PRICE_CHANGED.code);
    expect(error.payload).toEqual({
      expectedTotal: '140.00',
      total: '145.00',
      products: [{ id: 'p' }],
      promoCode: 'X',
    });
  });

  it('passes other errors and sales without certificates as they are', () => {
    const other = new Error('stock');
    expect(withCertificatesInPriceChange(other, d('100'))).toBe(other);
    expect(withCertificatesInPriceChange(productsChanged, d('0'))).toBe(productsChanged);
  });
});
