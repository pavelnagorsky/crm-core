import {
  NotAppliedReason,
  ProviderTransactionKind,
  SubscriptionPaymentStatus,
  TransactionDecision,
} from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { PaymentLinkState } from '../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../interfaces/payment-link-with-payments.interface.js';
import { paymentLinkState } from './payment-link-state.rules.js';

const NOW = new Date('2027-01-10T10:00:00Z');
const LATER = new Date('2027-01-11T10:00:00Z');
const BEFORE = new Date('2027-01-09T10:00:00Z');
const { CANCELED, PAID } = SubscriptionPaymentStatus;

const payment = (status: SubscriptionPaymentStatus, transactions = [{}]) => ({
  status,
  transactions,
});
const held = {
  kind: ProviderTransactionKind.PAYMENT,
  decision: TransactionDecision.NOT_APPLIED,
  reason: NotAppliedReason.SUPERSEDED,
  resolution: null,
};
const stateOf = (link: object) =>
  paymentLinkState(
    {
      payments: [],
      revokedAt: null,
      expiresAt: LATER,
      ...link,
    } as unknown as PaymentLinkWithPayments,
    NOW,
  );

describe('paymentLinkState', () => {
  it('without money the dates decide', () => {
    expect(stateOf({})).toBe(PaymentLinkState.ACTIVE);
    expect(stateOf({ expiresAt: NOW })).toBe(PaymentLinkState.EXPIRED);
    expect(stateOf({ revokedAt: BEFORE, expiresAt: BEFORE })).toBe(
      PaymentLinkState.REVOKED,
    );
  });

  it('money says more than the dates', () => {
    const ended = { revokedAt: BEFORE, expiresAt: BEFORE };
    const waiting = payment(CANCELED, [held]);
    expect(stateOf({ ...ended, payments: [waiting] })).toBe(
      PaymentLinkState.HELD,
    );
    expect(stateOf({ ...ended, payments: [waiting, payment(PAID)] })).toBe(
      PaymentLinkState.PAID,
    );
  });

  it.each([
    ['decided', { resolution: 'REFUNDED' }],
    ['a trial payment', { reason: NotAppliedReason.TEST_MODE }],
    ['a refund', { kind: ProviderTransactionKind.REFUND }],
  ])('%s: nothing is held', (_, differs) => {
    const payments = [payment(CANCELED, [{ ...held, ...differs }])];
    expect(stateOf({ payments })).toBe(PaymentLinkState.ACTIVE);
  });
});
