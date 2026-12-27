import { BillingPeriod } from '@prisma/client';
import { BusinessIncome } from '../../billing/interfaces/business-income.interface.js';
import { Money } from '../../billing/interfaces/money.interface.js';
import { PlanIncome } from '../../billing/interfaces/plan-income.interface.js';
import { sumByCurrency } from '../../billing/rules/platform-money.rules.js';
import { AI_PLAN } from '../constants/analytics.constants.js';
import { AnalyticsPlan } from '../interfaces/analytics-plan.interface.js';

export const totalIncome = (items: readonly BusinessIncome[]): Money[] =>
  sumByCurrency(items.flatMap(({ monthly }) => monthly ?? []));

/** What brings the money: the plans someone pays for and the AI, the biggest income in the first currency first. */
export function incomePlans(
  plans: readonly PlanIncome[],
  ai: readonly BusinessIncome[],
): AnalyticsPlan[] {
  const line = (
    key: string,
    name: string | null,
    items: readonly BusinessIncome[],
  ): AnalyticsPlan => ({
    key,
    name,
    paying: items.length,
    yearly: items.filter(
      ({ billingPeriod }) => billingPeriod === BillingPeriod.YEAR,
    ).length,
    monthlyIncome: totalIncome(items),
  });
  const byPlan = new Map<string, PlanIncome[]>();
  for (const item of plans)
    byPlan.set(item.planId, [...(byPlan.get(item.planId) ?? []), item]);
  const lines = [...byPlan].map(([id, items]) =>
    line(id, items[0].planName, items),
  );
  if (ai.length) lines.push(line(AI_PLAN, null, ai));
  const main = totalIncome([...plans, ...ai])[0]?.currency;
  const income = ({ monthlyIncome }: AnalyticsPlan) =>
    monthlyIncome
      .find(({ currency }) => currency === main)
      ?.amount.toNumber() ?? 0;
  return lines.sort((a, b) => income(b) - income(a) || b.paying - a.paying);
}
