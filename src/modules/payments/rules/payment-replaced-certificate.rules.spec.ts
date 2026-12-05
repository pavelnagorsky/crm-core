import { Payment, PaymentMethod, Prisma } from '@prisma/client';
import { replacedCertificateAmount } from './payment-replaced-certificate.rules.js';

const record = (
  method: PaymentMethod,
  amount: string,
  accountId: string | null = null,
): Pick<Payment, 'method' | 'accountId' | 'amount'> => ({
  method,
  accountId,
  amount: new Prisma.Decimal(amount),
});

describe('replacedCertificateAmount', () => {
  const replaced = [
    record(PaymentMethod.CERTIFICATE, '20.00', 'acc-1'),
    record(PaymentMethod.CARD, '5', null),
  ];

  it('is what the certificate paid in the replaced payment', () => {
    expect(replacedCertificateAmount(replaced, 'acc-1')?.toFixed(2)).toBe(
      '20.00',
    );
  });

  it('is null for a certificate the replaced payment did not use, or without one', () => {
    expect(replacedCertificateAmount(replaced, 'acc-2')).toBeNull();
    expect(replacedCertificateAmount([], 'acc-1')).toBeNull();
  });
});
