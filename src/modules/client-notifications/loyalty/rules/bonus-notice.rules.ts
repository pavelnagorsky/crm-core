import { LoyaltyRewardType, Prisma } from '@prisma/client';

const COUNT = new Intl.PluralRules('ru-RU');
const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const PERCENT = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

/** `123`, `1 250`: a balance as a number in a notice to a client. */
export function bonusNumberLabel(count: number): string {
  return NUMBER.format(count);
}

/** `1 бонус`, `3 бонуса`, `15 бонусов`: bonuses with the noun in a notice to a client. */
export function bonusCountLabel(count: number): string {
  const rule = COUNT.select(count);
  const noun = rule === 'one' ? 'бонус' : rule === 'few' ? 'бонуса' : 'бонусов';
  return `${bonusNumberLabel(count)} ${noun}`;
}

/**
 * What a level gives, in a notice to a client: `скидка 10% на услуги` or `5% бонусами`. The percent
 * of services; the products percent only when services get none.
 */
export function levelRewardLabel(level: {
  rewardType: LoyaltyRewardType;
  servicesPercent: Prisma.Decimal;
  productsPercent: Prisma.Decimal;
}): string {
  const services = level.servicesPercent.toNumber();
  const onProducts = services === 0 && level.productsPercent.toNumber() > 0;
  const percent = `${PERCENT.format(onProducts ? level.productsPercent.toNumber() : services)}%`;
  if (level.rewardType === LoyaltyRewardType.BONUS) return `${percent} бонусами`;
  return `скидка ${percent} на ${onProducts ? 'товары' : 'услуги'}`;
}
