import { Payment } from '@prisma/client';
import { PaymentChangeKind } from '../enums/payment-change-kind.enum.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentChange } from '../interfaces/payment-change.interface.js';

/**
 * Certificate records of a recorded or replacing payment that the client of the certificate
 * is told about: new certificates and those whose amount changed. A replacement that spends
 * a certificate for the same amount as before does not repeat the notice.
 */
export function redeemNoticeRecords(change: PaymentChange): Payment[] {
  if (
    change.kind !== PaymentChangeKind.RECORDED &&
    change.kind !== PaymentChangeKind.REPLACED
  )
    return [];
  const before = new Map(
    (change.previous?.payments ?? []).flatMap((record) =>
      record.method === PaymentMethod.CERTIFICATE && record.accountId
        ? [[record.accountId, record.amount] as const]
        : [],
    ),
  );
  return change.operation.payments.filter(
    (record) =>
      record.method === PaymentMethod.CERTIFICATE &&
      record.accountId !== null &&
      !before.get(record.accountId)?.equals(record.amount),
  );
}
