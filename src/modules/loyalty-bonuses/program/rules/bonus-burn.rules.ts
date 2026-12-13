import { LoyaltyBonusProgram } from '@prisma/client';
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
