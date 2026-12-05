import { Payment, Prisma } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';

/**
 * What a certificate paid in the payment a new one replaces; null when the replaced payment did
 * not use it. The ledger does not repeat the «оплачено сертификатом» notice for the same amount.
 */
export function replacedCertificateAmount(
  replaced: readonly Pick<Payment, 'method' | 'accountId' | 'amount'>[],
  accountId: string,
): Prisma.Decimal | null {
  return (
    replaced.find(
      (record) =>
        record.method === PaymentMethod.CERTIFICATE &&
        record.accountId === accountId,
    )?.amount ?? null
  );
}
