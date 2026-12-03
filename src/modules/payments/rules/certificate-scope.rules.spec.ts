import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { thrownAppException } from '../testing/thrown-app-exception.js';
import {
  assertCertificateScope,
  certificateBase,
} from './certificate-scope.rules.js';

const d = (value: string) => new Prisma.Decimal(value);
const base = { services: d('1000'), products: d('500') };
const part = (
  accountId: string,
  amount: string,
  forServices: boolean,
  forProducts: boolean,
) => ({ accountId, amount: d(amount), forServices, forProducts });

describe('certificateBase', () => {
  it('takes the lines the certificate may pay', () => {
    expect(certificateBase({ forServices: true, forProducts: true }, base).toFixed(2)).toBe('1500.00');
    expect(certificateBase({ forServices: true, forProducts: false }, base).toFixed(2)).toBe('1000.00');
    expect(certificateBase({ forServices: false, forProducts: true }, base).toFixed(2)).toBe('500.00');
  });
});

describe('assertCertificateScope', () => {
  it('lets each certificate pay up to its lines', () => {
    expect(() =>
      assertCertificateScope(
        [part('services', '1000', true, false), part('products', '500', false, true)],
        base,
      ),
    ).not.toThrow();
  });

  it('refuses a services-only certificate over the services: 409 with eligibleAmount', () => {
    const error = thrownAppException(() =>
      assertCertificateScope([part('a', '1000.01', true, false)], base),
    );
    expect(error.errorCode).toBe(ErrorCode.CERTIFICATE_SCOPE_EXCEEDED.code);
    expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    expect(error.payload).toEqual({ accountId: 'a', eligibleAmount: '1000.00' });
  });

  it('shares the services between certificates for services', () => {
    const error = thrownAppException(() =>
      assertCertificateScope(
        [part('a', '700', true, false), part('b', '400', true, false)],
        base,
      ),
    );
    expect(error.errorCode).toBe(ErrorCode.CERTIFICATE_SCOPE_EXCEEDED.code);
  });

  it('refuses any amount when the order has none of its lines', () => {
    const error = thrownAppException(() =>
      assertCertificateScope([part('a', '1', false, true)], {
        services: d('1000'),
        products: d('0'),
      }),
    );
    expect(error.payload).toEqual({ accountId: 'a', eligibleAmount: '0.00' });
  });
});
