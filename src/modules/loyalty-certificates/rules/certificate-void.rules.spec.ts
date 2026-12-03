import { Prisma } from '@prisma/client';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';
import { thrown } from '../testing/thrown.js';
import { assertRefundWithinBalance, voidRequestHash } from './certificate-void.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('assertRefundWithinBalance', () => {
  it('allows the whole balance and less', () => {
    expect(() => assertRefundWithinBalance(d('35'), d('35'))).not.toThrow();
    expect(() => assertRefundWithinBalance(d('0.01'), d('35'))).not.toThrow();
  });

  it('409 CERTIFICATE_REFUND_EXCEEDS_BALANCE with the balance', () => {
    const error = thrown(() => assertRefundWithinBalance(d('35.01'), d('35')));
    expect(error.getStatus()).toBe(409);
    expect(error.errorCode).toBe('CERTIFICATE_REFUND_EXCEEDS_BALANCE');
    expect(error.payload).toEqual({ balance: '35.00' });
  });
});

describe('voidRequestHash', () => {
  const intent = {
    accountId: 'a1',
    reason: 'Ошибка',
    refund: {
      amount: '10',
      method: CertificateRefundMethod.CASH,
      occurredAt: null,
    },
  };

  it('is the same for the same request, amounts and reason trimmed', () => {
    expect(voidRequestHash(intent)).toBe(
      voidRequestHash({
        ...intent,
        reason: ' Ошибка ',
        refund: { ...intent.refund, amount: '10.00' },
      }),
    );
  });

  it('differs by certificate, reason, amount, method and refund or not', () => {
    const base = voidRequestHash(intent);
    expect(voidRequestHash({ ...intent, accountId: 'a2' })).not.toBe(base);
    expect(voidRequestHash({ ...intent, reason: 'Другая' })).not.toBe(base);
    expect(
      voidRequestHash({ ...intent, refund: { ...intent.refund, amount: '11' } }),
    ).not.toBe(base);
    expect(
      voidRequestHash({
        ...intent,
        refund: { ...intent.refund, method: CertificateRefundMethod.CARD },
      }),
    ).not.toBe(base);
    expect(voidRequestHash({ ...intent, refund: null })).not.toBe(base);
  });
});
