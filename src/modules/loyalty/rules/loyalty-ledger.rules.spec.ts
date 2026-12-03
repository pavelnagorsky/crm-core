import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { LedgerAccountState } from '../interfaces/ledger-account-state.interface.js';
import { LedgerPlan } from '../interfaces/ledger-plan.interface.js';
import {
  planClientLink,
  planCredit,
  planExpire,
  planExtend,
  planIssue,
  planRedeem,
  planVoid,
} from './loyalty-ledger.rules.js';

const { ACTIVE, USED, EXPIRED, VOIDED } = LoyaltyAccountStatus;
const d = (value: string) => new Prisma.Decimal(value);
const state = (balance: string, status: LoyaltyAccountStatus) => ({
  balance: d(balance),
  status,
});

function lines(plan: LedgerPlan | null) {
  return plan?.entries.map((entry) => [
    entry.kind,
    entry.amount.toFixed(2),
    entry.balanceAfter.toFixed(2),
  ]);
}

function errorCode(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof AppException) return error.errorCode;
    throw error;
  }
  return undefined;
}

/** Runs plans in sequence and checks the journal invariants after each one. */
function replay(
  start: LedgerAccountState,
  steps: ((current: LedgerAccountState) => LedgerPlan | null)[],
) {
  let current = start;
  let sum = start.balance;
  for (const step of steps) {
    const plan = step(current);
    if (!plan) continue;
    for (const entry of plan.entries) {
      sum = sum.plus(entry.amount);
      expect(entry.balanceAfter.toFixed(2)).toBe(sum.toFixed(2));
      expect(entry.balanceAfter.gte(0)).toBe(true);
    }
    expect(plan.balance.toFixed(2)).toBe(sum.toFixed(2));
    current = plan;
  }
  return current;
}

describe('loyalty ledger rules', () => {
  it('issues the whole amount as ACTIVE', () => {
    const plan = planIssue(d('100.00'));
    expect(plan.status).toBe(ACTIVE);
    expect(lines(plan)).toEqual([['ISSUE', '100.00', '100.00']]);
    expect(() => planIssue(d('0'))).toThrow(RangeError);
  });

  it('redeems down to USED at zero', () => {
    const partial = planRedeem(state('100.00', ACTIVE), d('40.00'));
    expect(partial.status).toBe(ACTIVE);
    expect(lines(partial)).toEqual([['REDEEM', '-40.00', '60.00']]);
    const full = planRedeem(partial, d('60.00'));
    expect(full.status).toBe(USED);
    expect(full.balance.isZero()).toBe(true);
  });

  it('refuses a redemption beyond the balance or of an unusable account', () => {
    expect(errorCode(() => planRedeem(state('10.00', ACTIVE), d('10.01')))).toBe(
      'CERTIFICATE_BALANCE_EXCEEDED',
    );
    expect(errorCode(() => planRedeem(state('0.00', USED), d('1.00')))).toBe(
      'CERTIFICATE_BALANCE_EXCEEDED',
    );
    expect(errorCode(() => planRedeem(state('0.00', EXPIRED), d('1.00')))).toBe(
      'CERTIFICATE_EXPIRED',
    );
    expect(errorCode(() => planRedeem(state('0.00', VOIDED), d('1.00')))).toBe(
      'CERTIFICATE_VOIDED',
    );
    expect(() => planRedeem(state('10.00', ACTIVE), d('-1.00'))).toThrow(
      RangeError,
    );
  });

  it('returns money to ACTIVE and makes USED ACTIVE again', () => {
    const active = planCredit(
      state('60.00', ACTIVE),
      LoyaltyEntryKind.REDEEM_REVERSAL,
      d('40.00'),
    );
    expect(active.status).toBe(ACTIVE);
    expect(lines(active)).toEqual([['REDEEM_REVERSAL', '40.00', '100.00']]);
    const used = planCredit(state('0.00', USED), LoyaltyEntryKind.REFUND, d('15.00'));
    expect(used.status).toBe(ACTIVE);
    expect(lines(used)).toEqual([['REFUND', '15.00', '15.00']]);
  });

  it('writes the amount off at once on EXPIRED and VOIDED', () => {
    const expired = planCredit(
      state('0.00', EXPIRED),
      LoyaltyEntryKind.REDEEM_REVERSAL,
      d('25.00'),
    );
    expect(expired.status).toBe(EXPIRED);
    expect(expired.balance.isZero()).toBe(true);
    expect(lines(expired)).toEqual([
      ['REDEEM_REVERSAL', '25.00', '25.00'],
      ['EXPIRE', '-25.00', '0.00'],
    ]);
    const voided = planCredit(state('0.00', VOIDED), LoyaltyEntryKind.REFUND, d('5.00'));
    expect(voided.status).toBe(VOIDED);
    expect(lines(voided)).toEqual([
      ['REFUND', '5.00', '5.00'],
      ['VOID', '-5.00', '0.00'],
    ]);
  });

  it('expires a credit after the last valid day at once on USED and ACTIVE', () => {
    const used = planCredit(
      state('0.00', USED),
      LoyaltyEntryKind.REFUND,
      d('15.00'),
      true,
    );
    expect(used.status).toBe(EXPIRED);
    expect(used.balance.isZero()).toBe(true);
    expect(lines(used)).toEqual([
      ['REFUND', '15.00', '15.00'],
      ['EXPIRE', '-15.00', '0.00'],
    ]);
    // ACTIVE the job has not expired yet: the whole balance burns with the credit.
    const active = planCredit(
      state('10.00', ACTIVE),
      LoyaltyEntryKind.REDEEM_REVERSAL,
      d('5.00'),
      true,
    );
    expect(active.status).toBe(EXPIRED);
    expect(lines(active)).toEqual([
      ['REDEEM_REVERSAL', '5.00', '15.00'],
      ['EXPIRE', '-15.00', '0.00'],
    ]);
    // VOIDED stays VOID whatever the day.
    expect(
      planCredit(state('0.00', VOIDED), LoyaltyEntryKind.REFUND, d('5.00'), true)
        .status,
    ).toBe(VOIDED);
  });

  it('voids the whole balance once', () => {
    expect(lines(planVoid(state('70.00', ACTIVE)))).toEqual([
      ['VOID', '-70.00', '0.00'],
    ]);
    expect(planVoid(state('0.00', USED))?.status).toBe(VOIDED);
    expect(planVoid(state('0.00', VOIDED))).toBeNull();
  });

  it('expires the balance, or marks an empty account USED without a line', () => {
    const expired = planExpire(state('30.00', ACTIVE));
    expect(expired?.status).toBe(EXPIRED);
    expect(lines(expired)).toEqual([['EXPIRE', '-30.00', '0.00']]);
    const empty = planExpire(state('0.00', ACTIVE));
    expect(empty?.status).toBe(USED);
    expect(empty?.entries).toEqual([]);
    expect(planExpire(state('0.00', USED))).toBeNull();
    expect(planExpire(state('0.00', EXPIRED))).toBeNull();
  });

  it('extends: EXPIRED gets the burnt balance back, others a zero line', () => {
    const revived = planExtend(state('0.00', EXPIRED), d('30.00'));
    expect(revived.status).toBe(ACTIVE);
    expect(lines(revived)).toEqual([['EXTEND', '30.00', '30.00']]);
    const active = planExtend(state('30.00', ACTIVE), d('0'));
    expect(active.status).toBe(ACTIVE);
    expect(lines(active)).toEqual([['EXTEND', '0.00', '30.00']]);
    expect(planExtend(state('0.00', USED), d('0')).status).toBe(USED);
    expect(errorCode(() => planExtend(state('0.00', VOIDED), d('0')))).toBe(
      'CERTIFICATE_VOIDED',
    );
  });

  it('links a client with a zero line, never on VOIDED', () => {
    expect(lines(planClientLink(state('12.00', USED)))).toEqual([
      ['CLIENT_LINKED', '0.00', '12.00'],
    ]);
    expect(errorCode(() => planClientLink(state('0.00', VOIDED)))).toBe(
      'CERTIFICATE_VOIDED',
    );
  });

  it('keeps balance = sum of lines across a full life', () => {
    const end = replay(state('0.00', ACTIVE), [
      () => planIssue(d('100.00')),
      (s) => planRedeem(s, d('100.00')),
      (s) => planCredit(s, LoyaltyEntryKind.REDEEM_REVERSAL, d('100.00')),
      (s) => planRedeem(s, d('80.00')),
      (s) => planExpire(s),
      (s) => planCredit(s, LoyaltyEntryKind.REFUND, d('10.00')),
      (s) => planExtend(s, d('20.00')),
      (s) => planRedeem(s, d('5.00')),
      (s) => planVoid(s),
      (s) => planCredit(s, LoyaltyEntryKind.REDEEM_REVERSAL, d('5.00')),
    ]);
    expect(end.status).toBe(VOIDED);
    expect(end.balance.isZero()).toBe(true);
  });
});
