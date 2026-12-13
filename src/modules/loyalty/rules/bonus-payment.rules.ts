import { HttpStatus } from '@nestjs/common';
import { BonusSpendScope, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BonusPaymentUnavailableReason } from '../enums/bonus-payment-unavailable-reason.enum.js';
import { BonusEligibleBase } from '../interfaces/bonus-eligible-base.interface.js';
import { BonusPaymentInfo } from '../interfaces/bonus-payment-info.interface.js';
import { BonusPaymentTerms } from '../interfaces/bonus-payment-terms.interface.js';
import { BonusRedeemContext } from '../interfaces/bonus-redeem-context.interface.js';
import { BonusShareLine } from '../interfaces/bonus-share-line.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { RedeemIneligibility } from '../interfaces/redeem-ineligibility.interface.js';

/**
 * Paying with bonuses (docs/loyalty-stage2-api.md, section 6). Bonuses are a payment method, not a
 * discount: they pay a share of the eligible lines after every discount. 1 bonus = 1 unit of the
 * currency, always whole.
 */

/** The base of the limit: services, and products when the program lets bonuses pay them. */
export function bonusSpendBase(
  base: BonusEligibleBase,
  scope: BonusSpendScope,
): Prisma.Decimal {
  const services = Prisma.Decimal.max(0, base.services);
  return scope === BonusSpendScope.SERVICES_AND_PRODUCTS
    ? services.plus(Prisma.Decimal.max(0, base.products))
    : services;
}

/** floor(base × maxPaymentPercent / 100): the most bonuses may pay of these lines. */
export function bonusLimit(
  base: BonusEligibleBase,
  terms: Pick<BonusPaymentTerms, 'maxPaymentPercent' | 'spendScope'>,
): number {
  return bonusSpendBase(base, terms.spendScope)
    .mul(terms.maxPaymentPercent)
    .div(100)
    .floor()
    .toNumber();
}

/** Whole bonuses of a balance (the balance of a bonus account is whole). */
export function bonusBalance(
  account: Pick<LoyaltyAccountWithLocations, 'balance'> | null,
): number {
  return account ? account.balance.floor().toNumber() : 0;
}

/**
 * Why the bonus account cannot pay `amount`, in the contract order: program, client, balance,
 * limit (409 BONUS_PROGRAM_DISABLED, BONUS_NO_CLIENT, BONUS_BALANCE_EXCEEDED `{ balance }`,
 * BONUS_LIMIT_EXCEEDED `{ maxAmount }`). No account yet is a zero balance.
 */
export function bonusPaymentIneligibility(
  account: LoyaltyAccountWithLocations | null,
  amount: Prisma.Decimal,
  context: BonusRedeemContext,
): RedeemIneligibility | null {
  const conflict = (
    error: RedeemIneligibility['error'],
    responseValue: RedeemIneligibility['responseValue'] = {},
  ): RedeemIneligibility => ({ error, status: HttpStatus.CONFLICT, responseValue });
  if (!context.terms?.enabled) return conflict(ErrorCode.BONUS_PROGRAM_DISABLED);
  if (!context.clientId) return conflict(ErrorCode.BONUS_NO_CLIENT);
  const owned = account && account.clientId === context.clientId ? account : null;
  const balance = bonusBalance(owned);
  if (amount.gt(balance)) return conflict(ErrorCode.BONUS_BALANCE_EXCEEDED, { balance });
  const maxAmount = bonusLimit(context.base, context.terms);
  if (amount.gt(maxAmount)) return conflict(ErrorCode.BONUS_LIMIT_EXCEEDED, { maxAmount });
  return null;
}

/**
 * What the payment window shows: whether bonuses can pay, why not (program, client, balance,
 * eligible lines), and the most they can pay, certificates aside.
 */
export function bonusPaymentInfo(
  terms: BonusPaymentTerms | null,
  clientId: string | null,
  account: Pick<LoyaltyAccountWithLocations, 'balance'> | null,
  base: BonusEligibleBase,
): BonusPaymentInfo {
  const balance = clientId ? bonusBalance(account) : 0;
  const limit = terms ? bonusLimit(base, terms) : 0;
  const reason = !terms?.enabled
    ? BonusPaymentUnavailableReason.PROGRAM_DISABLED
    : !clientId
      ? BonusPaymentUnavailableReason.NO_CLIENT
      : balance <= 0
        ? BonusPaymentUnavailableReason.NO_BALANCE
        : limit <= 0
          ? BonusPaymentUnavailableReason.NO_ELIGIBLE_ITEMS
          : null;
  return {
    available: reason === null,
    reason,
    balance,
    maxAmount: reason === null ? Math.min(balance, limit) : 0,
    maxPaymentPercent: terms?.maxPaymentPercent ?? 0,
    spendScope: terms?.spendScope ?? BonusSpendScope.SERVICES,
  };
}

/**
 * The bonus part of a payment spread over the eligible lines in proportion to their price, in
 * kopecks; the rounding remainder goes to the most expensive line («Доля бонусов по строкам»).
 * Products take a share only with SERVICES_AND_PRODUCTS. Every line is in the map, 0 without a
 * share. Example: 60.00 and 40.00 paid with 20 bonuses - 12.00 and 8.00.
 */
export function bonusLineShares(
  lines: readonly BonusShareLine[],
  bonus: Prisma.Decimal,
  scope: BonusSpendScope,
): Map<string, Prisma.Decimal> {
  const shares = new Map(lines.map((line) => [line.id, MoneyUtils.decimal(0)]));
  const eligible = lines.filter(
    (line) =>
      line.amount.gt(0) &&
      (!line.product || scope === BonusSpendScope.SERVICES_AND_PRODUCTS),
  );
  if (bonus.lte(0) || !eligible.length) return shares;
  const total = eligible.reduce((sum, line) => sum + MoneyUtils.toMinor(line.amount), 0);
  const bonusMinor = MoneyUtils.toMinor(bonus.toDecimalPlaces(2));
  let given = 0;
  let largest = eligible[0];
  for (const line of eligible) {
    const minor = MoneyUtils.toMinor(line.amount);
    if (minor > MoneyUtils.toMinor(largest.amount)) largest = line;
    const part = Math.floor((bonusMinor * minor) / total);
    shares.set(line.id, MoneyUtils.fromMinor(part));
    given += part;
  }
  shares.set(
    largest.id,
    shares.get(largest.id)!.plus(MoneyUtils.fromMinor(bonusMinor - given)),
  );
  return shares;
}
