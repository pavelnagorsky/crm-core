import { LoyaltyBonusProgram, LoyaltyLevel, LoyaltyRewardType } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { auditSnapshot } from '../../audit/utils/audit-snapshot.js';
import { LoyaltyLevelsInvalidReason } from '../enums/loyalty-levels-invalid-reason.enum.js';
import { BonusLevelData } from '../interfaces/bonus-level-data.interface.js';
import { BonusLevelsPlan } from '../interfaces/bonus-levels-plan.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';

/** Program columns of the audit entry, then `levels` as one line. */
const PROGRAM_AUDIT_FIELDS = [
  'enabled',
  'countPurchasesFrom',
  'maxPaymentPercent',
  'bonusSpendScope',
  'earnOnPrepaidSales',
  'expiryDays',
  'welcomeBonus',
  'referralBonus',
  'referralMonthlyLimit',
] as const satisfies readonly (keyof LoyaltyBonusProgram)[];

const REWARD_LABELS: Record<LoyaltyRewardType, string> = {
  [LoyaltyRewardType.BONUS]: 'бонусы',
  [LoyaltyRewardType.DISCOUNT]: 'скидка',
};

/**
 * Why the levels of a save are refused (400 LOYALTY_LEVELS_INVALID), in the contract order; null
 * when they are fine. `savedIds` are the levels of the program now.
 */
export function levelsInvalidReason(
  levels: readonly BonusLevelData[],
  savedIds: ReadonlySet<string>,
): LoyaltyLevelsInvalidReason | null {
  if (!levels[0]?.threshold.isZero())
    return LoyaltyLevelsInvalidReason.FIRST_NOT_ZERO;
  for (let index = 1; index < levels.length; index++)
    if (!levels[index].threshold.gt(levels[index - 1].threshold))
      return LoyaltyLevelsInvalidReason.NOT_ASCENDING;
  const names = levels.map((level) => level.name.trim().toLocaleLowerCase('ru'));
  if (new Set(names).size !== names.length)
    return LoyaltyLevelsInvalidReason.DUPLICATE_NAME;
  const ids = levels.flatMap((level) => (level.id ? [level.id] : []));
  if (new Set(ids).size !== ids.length || ids.some((id) => !savedIds.has(id)))
    return LoyaltyLevelsInvalidReason.UNKNOWN_ID;
  return null;
}

/** The levels of a save at their places and the saved levels it drops. */
export function planLevels(
  saved: readonly Pick<LoyaltyLevel, 'id'>[],
  levels: readonly BonusLevelData[],
): BonusLevelsPlan {
  const kept = new Set(levels.flatMap((level) => (level.id ? [level.id] : [])));
  return {
    levels: [...levels],
    deletedIds: saved.map((level) => level.id).filter((id) => !kept.has(id)),
  };
}

/**
 * Who has which level may differ after the save: a level was added or removed, or a threshold
 * moved. Names, reward types and percents do not move anyone.
 */
export function levelThresholdsChanged(
  before: readonly LoyaltyLevel[],
  after: readonly LoyaltyLevel[],
): boolean {
  const key = (levels: readonly LoyaltyLevel[]) =>
    levels.map((level) => `${level.id}:${level.threshold.toFixed(2)}`).join('|');
  return key(before) !== key(after);
}

/** The program as the audit entry compares it; `levels` is one readable line. */
export function programAuditSnapshot(
  program: BonusProgramWithLevels,
  currency: string,
): Record<string, string | null> {
  return {
    ...auditSnapshot(
      {
        ...program,
        countPurchasesFrom: TimeUtils.dateOnlyStr(program.countPurchasesFrom),
      },
      PROGRAM_AUDIT_FIELDS,
    ),
    levels: program.levels.map((level) => levelText(level, currency)).join('; '),
  };
}

/** «VIP: от 1 500,00 BYN, скидка 10% / 5%». */
function levelText(level: LoyaltyLevel, currency: string): string {
  const percent = (value: LoyaltyLevel['servicesPercent']) =>
    `${value.toString().replace('.', ',')}%`;
  return `${level.name}: от ${MoneyUtils.formatCurrency(
    MoneyUtils.format(level.threshold),
    currency,
  )}, ${REWARD_LABELS[level.rewardType]} ${percent(level.servicesPercent)} / ${percent(level.productsPercent)}`;
}
