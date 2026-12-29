import {
  BillingPeriod,
  Prisma,
  SubscriptionEvent,
  SubscriptionEventType,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AiPackOfferResolver } from '../compute/ai-pack-offer.resolver.js';
import { AiPackWithPrices } from '../interfaces/ai-pack-with-prices.interface.js';
import { BusinessIncome } from '../interfaces/business-income.interface.js';
import { MoneyStep } from '../interfaces/money-step.type.js';
import { Money } from '../interfaces/money.interface.js';
import { PaidAiTerms } from '../interfaces/paid-ai-terms.interface.js';
import { PlanChangeMoneyStep } from '../interfaces/plan-change-money-step.interface.js';
import { SubscriptionEndFacts } from '../interfaces/subscription-end-facts.interface.js';
import { SubscriptionPrice } from '../interfaces/subscription-price.interface.js';

/** A client is lost this many days after the end. */
export const CHURN_DAYS = 14;

/** Money that came: free days are recorded as paid too, as a GIFT. */
export const RECEIVED_PAYMENT_WHERE = {
  status: SubscriptionPaymentStatus.PAID,
  source: { not: PaymentSource.GIFT },
} satisfies Prisma.SubscriptionPaymentWhereInput;

/** Events that move the end of what is paid with money. Free days (PERIOD_EXTENDED) do not. */
export const MONEY_EVENT_TYPES: SubscriptionEventType[] = [
  SubscriptionEventType.PAYMENT_APPLIED,
  SubscriptionEventType.PLAN_CHANGED,
  SubscriptionEventType.PAYMENT_REFUNDED,
];

/** A payment for the AI and its refund write the same events: they are not steps. */
export function moneyStep({
  type,
  payload,
  createdAt,
}: Pick<
  SubscriptionEvent,
  'type' | 'payload' | 'createdAt'
>): MoneyStep | null {
  const values = payload as Record<string, unknown>;
  if (type === SubscriptionEventType.PLAN_CHANGED)
    return {
      at: createdAt,
      paidUntilBefore: dateOf(values.paidUntilBefore),
      paidUntilAfter: dateOf(values.paidUntilAfter),
    };
  if (type === SubscriptionEventType.PAYMENT_REFUNDED)
    // Without the fact the refund has left the access as it was.
    return values.purpose === SubscriptionPaymentPurpose.PLAN &&
      'moneyPaidUntil' in values
      ? { at: createdAt, moneyPaidUntil: dateOf(values.moneyPaidUntil) }
      : null;
  const periodEnd = dateOf(values.periodEnd);
  return type === SubscriptionEventType.PAYMENT_APPLIED &&
    values.purpose === SubscriptionPaymentPurpose.PLAN &&
    periodEnd
    ? { at: createdAt, periodEnd }
    : null;
}

/**
 * Up to when the plan is paid with money; null: never. The end of the last payment, moved by every change of the plan
 * and every refund after it. `paidUntil` cannot be taken instead: it holds the days given for free.
 */
export function moneyPaidUntil(
  steps: readonly MoneyStep[],
  trialEndsAt: Date,
): Date | null {
  return steps.reduce<Date | null>((paid, step) => {
    if ('periodEnd' in step) return step.periodEnd;
    if ('moneyPaidUntil' in step) return step.moneyPaidUntil;
    return paid && afterPlanChange(paid, step, trialEndsAt);
  }, null);
}

/** «Платит». During the trial too, when the plan is paid ahead. */
export function isPaying(paidWithMoney: Date | null, now: Date): boolean {
  return paidWithMoney !== null && paidWithMoney > now;
}

/** «На подаренных днях». */
export function isOnGiftedDays(
  {
    paidUntil,
    moneyPaidUntil: paid,
  }: Pick<SubscriptionEndFacts, 'paidUntil' | 'moneyPaidUntil'>,
  now: Date,
): boolean {
  return !isPaying(paid, now) && paidUntil !== null && paidUntil > now;
}

/**
 * Since when the business counts as «Не продлил», maybe a moment ahead; null: it never paid. It is after the access is over
 * and 14 days have passed, or at once with the mark «Не продлевает».
 */
export function notRenewedAt(
  facts: SubscriptionEndFacts,
  notRenewingAt: Date | null,
): Date | null {
  const { moneyPaidUntil: paid, paidUntil, accessEndsAt, timezone } = facts;
  if (!paid) return null;
  const waited = TimeUtils.addDaysInTz(paidUntil ?? paid, CHURN_DAYS, timezone);
  const known =
    notRenewingAt && notRenewingAt < waited ? notRenewingAt : waited;
  return known > accessEndsAt ? known : accessEndsAt;
}

/**
 * The same for «Не купил»; null: it has paid. Free days move the end of the access, so their owner is not lost yet.
 */
export function notBoughtAt(facts: SubscriptionEndFacts): Date | null {
  return facts.moneyPaidUntil
    ? null
    : TimeUtils.addDaysInTz(facts.accessEndsAt, CHURN_DAYS, facts.timezone);
}

/** Regular income a month: a year is a twelfth. Not rounded: the totals are. */
export function monthlyIncome(
  { currency, amount }: Pick<SubscriptionPrice, 'currency' | 'amount'>,
  period: BillingPeriod,
): Money {
  return {
    currency,
    amount: period === BillingPeriod.YEAR ? amount.div(12) : amount,
  };
}

/**
 * Regular income from a paid pack of the AI, by its price today. The own pack has no price of a year, and a pack may lose
 * its price: then by what was paid.
 */
export function aiMonthlyIncome(
  { month, ...terms }: PaidAiTerms,
  packs: readonly AiPackWithPrices[],
): Money {
  const period = month.payment.billingPeriod ?? BillingPeriod.MONTH;
  const offer = AiPackOfferResolver.find(packs, terms, month.dialogs);
  const listed = period === BillingPeriod.YEAR ? offer?.year : offer?.month;
  return monthlyIncome(
    listed && offer?.currency
      ? { currency: offer.currency, amount: listed }
      : month.payment,
    period,
  );
}

/** Totals by currency, from the first one met; currencies never add up. */
export function sumByCurrency(items: readonly Money[]): Money[] {
  const totals = new Map<string, Prisma.Decimal>();
  for (const { currency, amount } of items)
    totals.set(currency, amount.add(totals.get(currency) ?? 0));
  return [...totals].map(([currency, amount]) => ({
    currency,
    amount: MoneyUtils.quantize(amount),
  }));
}

/** The regular income of these businesses together. */
export const totalIncome = (items: readonly BusinessIncome[]): Money[] =>
  sumByCurrency(items.flatMap(({ monthly }) => monthly ?? []));

/** The paid rest is converted to days of the new plan; the gifted days after it are not a part of it. */
function afterPlanChange(
  paid: Date,
  { at, paidUntilBefore, paidUntilAfter }: PlanChangeMoneyStep,
  trialEndsAt: Date,
): Date {
  const from = Math.max(at.getTime(), trialEndsAt.getTime());
  const rest = paid.getTime() - from;
  if (rest <= 0 || !paidUntilBefore || !paidUntilAfter) return paid;
  const before = paidUntilBefore.getTime();
  const after = paidUntilAfter.getTime();
  if (before === after || before <= from) return paid;
  return new Date(from + Math.round((rest * (after - from)) / (before - from)));
}

function dateOf(value: unknown): Date | null {
  return typeof value === 'string' ? new Date(value) : null;
}
