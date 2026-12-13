import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentJournalRecord } from '../interfaces/payment-journal-record.interface.js';
import { PaymentPart } from '../interfaces/payment-part.interface.js';
import { RefundSplit } from '../interfaces/refund-split.interface.js';
import { ACCOUNT_METHODS } from '../constants/payment-account-methods.constants.js';
import { accountNetAmount, paymentTotals } from './payment-state.rules.js';

const ZERO = MoneyUtils.decimal(0);

/**
 * The refund method is derived, never asked (owner decision 2026-12-06): money goes back the
 * way the order was paid. The part paid by certificates goes back to them (in the order they
 * paid, each at most what it brought net of its refunds), then to bonuses (whole, at most what
 * they brought net), then card up to the card paid net of card refunds, then cash up to the
 * cash paid net (docs/loyalty-stage2-api.md, section 6). Example: 30 cash + 30 card, refund 50 -
 * 30 card and 20 cash. Parts cover at most `refundable`; the rest is `unmarked`. A refund of
 * marked payments refuses it, a refund the domain caps (a return, a void) gives it back with no
 * journal record, as the unmarked payment had none.
 */
export function refundSplit(
  records: readonly PaymentJournalRecord[],
  amount: Prisma.Decimal,
): RefundSplit {
  const sources: PaymentPart[] = [];
  for (const method of ACCOUNT_METHODS)
    for (const accountId of accountsOf(records, method))
      sources.push({ method, accountId, amount: accountNetAmount(records, accountId) });
  const totals = paymentTotals(records);
  sources.push({ method: PaymentMethod.CARD, accountId: null, amount: totals.cardAmount });
  sources.push({ method: PaymentMethod.CASH, accountId: null, amount: totals.cashAmount });
  let left = Prisma.Decimal.max(ZERO, amount);
  let refundable = ZERO;
  const parts: PaymentPart[] = [];
  for (const source of sources) {
    if (source.amount.lte(0)) continue;
    refundable = refundable.plus(source.amount);
    if (left.lte(0)) continue;
    const fit = Prisma.Decimal.min(left, source.amount);
    // Bonuses are whole: the fraction goes on to card and cash.
    const take = source.method === PaymentMethod.BONUS ? fit.floor() : fit;
    if (take.lte(0)) continue;
    parts.push({ ...source, amount: take });
    left = left.minus(take);
  }
  return { parts, refundable, unmarked: left };
}

/**
 * The split as a location with payment tracking off shows it: no cash or card, nothing
 * unmarked - only what goes back to certificates and bonuses, which are tracked anyway.
 */
export function untrackedRefundSplit<T extends RefundSplit>(split: T): T {
  return {
    ...split,
    parts: split.parts.filter((part) => ACCOUNT_METHODS.includes(part.method)),
    unmarked: ZERO,
  };
}

/** Accounts of the active records of a method, in the order they paid. */
function accountsOf(
  records: readonly PaymentJournalRecord[],
  method: PaymentMethod,
): string[] {
  return [
    ...new Set(
      records.flatMap((record) =>
        !record.voidedAt && record.method === method && record.accountId
          ? [record.accountId]
          : [],
      ),
    ),
  ];
}
