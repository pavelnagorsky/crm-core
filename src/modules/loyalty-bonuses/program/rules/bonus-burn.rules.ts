import { LoyaltyBonusProgram, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { BonusBurnAccount } from '../interfaces/bonus-burn-account.interface.js';

/**
 * The day the bonuses of an account burn without visits (docs/loyalty-stage2-api.md, section 9):
 * the latest of the last activity, the day the program was switched on and the day the account
 * was made, plus `expiryDays`, days in the brand zone. Null when nothing burns: the program is
 * off or keeps bonuses forever, or the balance is empty.
 */
export function bonusBurnDay(
  account: BonusBurnAccount,
  program: Pick<LoyaltyBonusProgram, 'enabled' | 'enabledAt' | 'expiryDays'> | null,
  timezone: string,
): string | null {
  if (!program?.enabled || program.expiryDays === null || account.balance <= 0) return null;
  const days = [
    TimeUtils.zonedDateStr(account.createdAt, timezone),
    ...(account.lastActivityOn ? [TimeUtils.dateOnlyStr(account.lastActivityOn)] : []),
    ...(program.enabledAt ? [TimeUtils.zonedDateStr(program.enabledAt, timezone)] : []),
  ];
  const from = days.reduce((latest, day) => (day > latest ? day : latest));
  return TimeUtils.addDaysStr(from, program.expiryDays);
}

/**
 * Bonus accounts whose burn day comes by `day`, as a query prefilter: a positive balance, made
 * and last active `expiryDays` or more before it. Null when nothing can burn by then: the
 * program keeps bonuses forever or was switched on too recently. `bonusBurnDay` decides each.
 */
export function bonusBurnWhere(
  program: Pick<LoyaltyBonusProgram, 'enabledAt' | 'expiryDays'>,
  day: string,
  timezone: string,
): Prisma.LoyaltyAccountWhereInput | null {
  if (program.expiryDays === null) return null;
  const cutoff = TimeUtils.addDaysStr(day, -program.expiryDays);
  if (program.enabledAt && TimeUtils.zonedDateStr(program.enabledAt, timezone) > cutoff)
    return null;
  return {
    balance: { gt: 0 },
    createdAt: { lt: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(cutoff, 1), timezone) },
    OR: [{ lastActivityOn: null }, { lastActivityOn: { lte: TimeUtils.dateOnly(cutoff) } }],
  };
}
