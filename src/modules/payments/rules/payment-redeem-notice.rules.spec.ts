import { PaymentMethod, PaymentType, Prisma } from '@prisma/client';
import { PaymentChangeKind } from '../enums/payment-change-kind.enum.js';
import { PaymentChange } from '../interfaces/payment-change.interface.js';
import { PaymentOperationWithPayments } from '../interfaces/payment-operation-with-payments.interface.js';
import { redeemNoticeRecords } from './payment-redeem-notice.rules.js';

function operation(
  id: string,
  parts: Array<[PaymentMethod, string, string?]>,
): PaymentOperationWithPayments {
  return {
    id,
    type: PaymentType.PAYMENT,
    payments: parts.map(([method, amount, accountId]) => ({
      method,
      accountId: accountId ?? null,
      amount: new Prisma.Decimal(amount),
    })),
  } as unknown as PaymentOperationWithPayments;
}

function change(
  kind: PaymentChangeKind,
  current: PaymentOperationWithPayments,
  previous: PaymentOperationWithPayments | null = null,
): PaymentChange {
  return {
    kind,
    locationId: 'location-1',
    orderId: 'order-1',
    currency: 'BYN',
    operation: current,
    previous,
    amountDue: null,
    reason: null,
    certificateCodes: new Map(),
  };
}

const accounts = (records: ReturnType<typeof redeemNoticeRecords>) =>
  records.map((record) => record.accountId);

describe('redeemNoticeRecords', () => {
  it('takes every certificate of a new payment', () => {
    const recorded = change(
      PaymentChangeKind.RECORDED,
      operation('op-1', [
        [PaymentMethod.CERTIFICATE, '20', 'acc-1'],
        [PaymentMethod.CASH, '10'],
      ]),
    );
    expect(accounts(redeemNoticeRecords(recorded))).toEqual(['acc-1']);
  });

  it('skips a certificate whose amount the replacement kept', () => {
    const replaced = change(
      PaymentChangeKind.REPLACED,
      operation('op-2', [
        [PaymentMethod.CERTIFICATE, '20', 'acc-1'],
        [PaymentMethod.CERTIFICATE, '15', 'acc-2'],
        [PaymentMethod.CERTIFICATE, '5', 'acc-3'],
      ]),
      operation('op-1', [
        [PaymentMethod.CERTIFICATE, '20.00', 'acc-1'],
        [PaymentMethod.CERTIFICATE, '10', 'acc-2'],
        [PaymentMethod.CARD, '5'],
      ]),
    );
    expect(accounts(redeemNoticeRecords(replaced))).toEqual(['acc-2', 'acc-3']);
  });

  it('ignores voids and refunds', () => {
    const voided = change(
      PaymentChangeKind.VOIDED,
      operation('op-1', [[PaymentMethod.CERTIFICATE, '20', 'acc-1']]),
    );
    const refunded = change(
      PaymentChangeKind.REFUNDED,
      operation('op-1', [[PaymentMethod.CERTIFICATE, '20', 'acc-1']]),
    );
    expect(redeemNoticeRecords(voided)).toEqual([]);
    expect(redeemNoticeRecords(refunded)).toEqual([]);
  });
});
