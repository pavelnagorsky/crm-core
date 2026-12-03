import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { LedgerAccountState } from '../interfaces/ledger-account-state.interface.js';
import { LedgerPlan } from '../interfaces/ledger-plan.interface.js';
import { LedgerPlannedEntry } from '../interfaces/ledger-planned-entry.interface.js';

/**
 * Journal rules of a loyalty account (docs/loyalty-stage1-api.md, «Инварианты»): every balance
 * change is a line, the last balanceAfter is the balance, the balance never goes below zero.
 * Pure functions: the ledger service applies the plans under the account lock.
 */

const ZERO = new Prisma.Decimal(0);

function positive(amount: Prisma.Decimal): void {
  if (!amount.isFinite() || amount.lte(0))
    throw new RangeError(`Loyalty amount must be positive: ${amount.toString()}`);
}

function line(
  kind: LoyaltyEntryKind,
  amount: Prisma.Decimal,
  balanceAfter: Prisma.Decimal,
): LedgerPlannedEntry {
  return { kind, amount, balanceAfter };
}

function assertNotVoided(state: LedgerAccountState): void {
  if (state.status === LoyaltyAccountStatus.VOIDED)
    throw new AppException(ErrorCode.CERTIFICATE_VOIDED, HttpStatus.CONFLICT);
}

/** Sale: the whole amount, ACTIVE. */
export function planIssue(amount: Prisma.Decimal): LedgerPlan {
  positive(amount);
  return {
    balance: amount,
    status: LoyaltyAccountStatus.ACTIVE,
    entries: [line(LoyaltyEntryKind.ISSUE, amount, amount)],
  };
}

/**
 * Payment with the account: only ACTIVE, not more than the balance. A zero balance makes it
 * USED. Validity by the payment day is the caller's check (see certificate eligibility).
 */
export function planRedeem(
  state: LedgerAccountState,
  amount: Prisma.Decimal,
): LedgerPlan {
  positive(amount);
  assertNotVoided(state);
  if (state.status === LoyaltyAccountStatus.EXPIRED)
    throw new AppException(ErrorCode.CERTIFICATE_EXPIRED, HttpStatus.CONFLICT);
  if (amount.gt(state.balance) || state.status !== LoyaltyAccountStatus.ACTIVE)
    throw new AppException(
      ErrorCode.CERTIFICATE_BALANCE_EXCEEDED,
      HttpStatus.CONFLICT,
    );
  const balance = state.balance.minus(amount);
  return {
    balance,
    status: balance.isZero()
      ? LoyaltyAccountStatus.USED
      : LoyaltyAccountStatus.ACTIVE,
    entries: [line(LoyaltyEntryKind.REDEEM, amount.neg(), balance)],
  };
}

/**
 * Money back to the account: a reversed payment (REDEEM_REVERSAL) or a refund to it (REFUND).
 * USED becomes ACTIVE. On EXPIRED or VOIDED the amount is written off at once by EXPIRE or VOID
 * of the same amount: the client gets nothing back and the liability does not grow.
 * `pastValidity` (the credit falls after the last valid day, in the account zone) does the
 * same for ACTIVE and USED: EXPIRE of the whole balance right after, EXPIRED. The expiry job
 * would otherwise burn it later with a date before the credit.
 */
export function planCredit(
  state: LedgerAccountState,
  kind: typeof LoyaltyEntryKind.REDEEM_REVERSAL | typeof LoyaltyEntryKind.REFUND,
  amount: Prisma.Decimal,
  pastValidity = false,
): LedgerPlan {
  positive(amount);
  const credited = state.balance.plus(amount);
  const entries = [line(kind, amount, credited)];
  if (
    state.status === LoyaltyAccountStatus.EXPIRED ||
    state.status === LoyaltyAccountStatus.VOIDED
  ) {
    const writeOff =
      state.status === LoyaltyAccountStatus.EXPIRED
        ? LoyaltyEntryKind.EXPIRE
        : LoyaltyEntryKind.VOID;
    entries.push(line(writeOff, amount.neg(), state.balance));
    return { balance: state.balance, status: state.status, entries };
  }
  if (pastValidity) {
    entries.push(line(LoyaltyEntryKind.EXPIRE, credited.neg(), ZERO));
    return { balance: ZERO, status: LoyaltyAccountStatus.EXPIRED, entries };
  }
  return { balance: credited, status: LoyaltyAccountStatus.ACTIVE, entries };
}

/** Voids the account: VOID of the whole balance (0 too). Null when it is already VOIDED. */
export function planVoid(state: LedgerAccountState): LedgerPlan | null {
  if (state.status === LoyaltyAccountStatus.VOIDED) return null;
  return {
    balance: ZERO,
    status: LoyaltyAccountStatus.VOIDED,
    entries: [line(LoyaltyEntryKind.VOID, state.balance.neg(), ZERO)],
  };
}

/**
 * Expiry of an ACTIVE account: EXPIRE of the balance; with no balance just USED, no line.
 * Null when the account is not ACTIVE.
 */
export function planExpire(state: LedgerAccountState): LedgerPlan | null {
  if (state.status !== LoyaltyAccountStatus.ACTIVE) return null;
  if (state.balance.isZero())
    return { balance: ZERO, status: LoyaltyAccountStatus.USED, entries: [] };
  return {
    balance: ZERO,
    status: LoyaltyAccountStatus.EXPIRED,
    entries: [line(LoyaltyEntryKind.EXPIRE, state.balance.neg(), ZERO)],
  };
}

/**
 * Validity extension. An EXPIRED account gets back `burntAmount` (the amount of its last EXPIRE
 * line) and becomes ACTIVE; otherwise the line has amount 0 and the status stays.
 */
export function planExtend(
  state: LedgerAccountState,
  burntAmount: Prisma.Decimal,
): LedgerPlan {
  assertNotVoided(state);
  if (state.status === LoyaltyAccountStatus.EXPIRED && burntAmount.gt(0)) {
    const balance = state.balance.plus(burntAmount);
    return {
      balance,
      status: LoyaltyAccountStatus.ACTIVE,
      entries: [line(LoyaltyEntryKind.EXTEND, burntAmount, balance)],
    };
  }
  const status =
    state.status === LoyaltyAccountStatus.EXPIRED
      ? state.balance.gt(0)
        ? LoyaltyAccountStatus.ACTIVE
        : LoyaltyAccountStatus.USED
      : state.status;
  return {
    balance: state.balance,
    status,
    entries: [line(LoyaltyEntryKind.EXTEND, ZERO, state.balance)],
  };
}

/** The zero CLIENT_LINKED line at the given balance. */
export function clientLinkEntry(balance: Prisma.Decimal): LedgerPlannedEntry {
  return line(LoyaltyEntryKind.CLIENT_LINKED, ZERO, balance);
}

/**
 * Client link or unlink by hand or by a payment: a zero line, the status stays. Not on
 * VOIDED. Removing the link of a reversed payment uses `clientLinkEntry` on any status.
 */
export function planClientLink(state: LedgerAccountState): LedgerPlan {
  assertNotVoided(state);
  return {
    balance: state.balance,
    status: state.status,
    entries: [clientLinkEntry(state.balance)],
  };
}
