import { Payment } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';

/** Display order of the methods of an operation: certificates, cash, card. */
const METHOD_RANK: Record<PaymentMethod, number> = {
  [PaymentMethod.CERTIFICATE]: 0,
  [PaymentMethod.CASH]: 1,
  [PaymentMethod.CARD]: 2,
};

/** Records of an operation in display order: certificates by code, then cash, then card. */
export function orderedPaymentParts<
  T extends Pick<Payment, 'method' | 'accountId'>,
>(records: readonly T[], certificateCodes: ReadonlyMap<string, string>): T[] {
  const code = (record: T) =>
    (record.accountId && certificateCodes.get(record.accountId)) || '';
  return [...records].sort(
    (left, right) =>
      METHOD_RANK[left.method] - METHOD_RANK[right.method] ||
      code(left).localeCompare(code(right)),
  );
}
