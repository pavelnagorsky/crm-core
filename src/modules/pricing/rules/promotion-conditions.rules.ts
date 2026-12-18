import {
  PriceRuleTargetType,
  PriceValueType,
  PromotionChannel,
  PromotionClientFilter,
  PromotionLimitPeriod,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PriceRuleRecord } from '../interfaces/price-rule-record.interface.js';
import { PromotionConditionsInput } from '../interfaces/promotion-conditions-input.interface.js';
import { PromotionStaffGroup } from '../interfaces/promotion-staff-group.interface.js';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;
const TARGET_NAME_LIMIT = 3;
const WEEKDAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
/** Months in the genitive: "1 декабря". */
const MONTHS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];
const LIMIT_PERIOD_TEXT: Record<PromotionLimitPeriod, string> = {
  [PromotionLimitPeriod.ALL_TIME]: '',
  [PromotionLimitPeriod.YEAR]: ' в год',
  [PromotionLimitPeriod.MONTH]: ' в месяц',
  [PromotionLimitPeriod.WEEK]: ' в неделю',
};
export const PROMOTION_ONE_DISCOUNT_LINE =
  'Скидки не суммируются, применим самую выгодную';

type ConditionTarget = PromotionConditionsInput['targets'][number];

const isProduct = (target: ConditionTarget): boolean =>
  target.type === PriceRuleTargetType.PRODUCT ||
  target.type === PriceRuleTargetType.PRODUCT_CATEGORY;

/** Names of the targets that still exist, by kind and inclusion. */
function targetNames(
  input: PromotionConditionsInput,
  products: boolean,
  excluded: boolean,
): string[] {
  return input.targets
    .filter(
      (target) =>
        isProduct(target) === products &&
        target.excluded === excluded &&
        target.name !== null,
    )
    .map((target) => `«${target.name}»`);
}

/** The promotion reaches no service or bundle: products only. */
function productsOnly(input: PromotionConditionsInput): boolean {
  return (
    !input.appliesToAllServices &&
    !input.targets.some((target) => !isProduct(target) && !target.excluded)
  );
}

/** "40.00" -> "40", "12.50" -> "12,5", "0.05" -> "0,05". */
export function formatPromotionNumber(value: string): string {
  const [whole, fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole;
}

function money(value: string, currency: string): string {
  return `${formatPromotionNumber(value)} ${currency}`;
}

/** "A", "A и B", "A, B и C". */
function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1]}`;
}

/** Up to 3 names, the rest as "и ещё N". */
function nameList(names: readonly string[]): string {
  if (names.length <= TARGET_NAME_LIMIT) return joinAnd(names);
  const rest = names.length - TARGET_NAME_LIMIT;
  return `${names.slice(0, TARGET_NAME_LIMIT).join(', ')} и ещё ${rest}`;
}

/** "Скидка 15%", "Скидка 5 BYN". */
export function promotionSizeText(input: PromotionConditionsInput): string {
  return input.valueType === PriceValueType.PERCENT
    ? `Скидка ${formatPromotionNumber(input.value)}%`
    : `Скидка ${money(input.value, input.currency)}`;
}

/**
 * What the discount is taken from: "на все услуги", "на «Маникюр» и «Педикюр»". An amount is
 * taken from every service or product, so it is said as "на каждую услугу".
 */
export function promotionScopeText(input: PromotionConditionsInput): string {
  const each = input.valueType === PriceValueType.AMOUNT;
  const all = (what: string, excluded: readonly string[]): string =>
    excluded.length === 0 ? what : `${what}, кроме: ${nameList(excluded)}`;
  const segments: string[] = [];
  if (input.appliesToAllServices && input.appliesToAllProducts)
    segments.push(
      all(each ? 'каждую услугу и каждый товар' : 'все услуги и товары', [
        ...targetNames(input, false, true),
        ...targetNames(input, true, true),
      ]),
    );
  else {
    if (input.appliesToAllServices)
      segments.push(all(each ? 'каждую услугу' : 'все услуги', targetNames(input, false, true)));
    if (input.appliesToAllProducts)
      segments.push(all(each ? 'каждый товар' : 'все товары', targetNames(input, true, true)));
  }
  // Included targets: services first, then products.
  const included = [
    ...targetNames(input, false, false),
    ...targetNames(input, true, false),
  ];
  if (included.length > 0 || segments.length === 0)
    segments.push(nameList(included));
  // "кроме: A и B" already holds an "и": the next part goes after a semicolon.
  const separator = segments.some((segment) => segment.includes('кроме:'))
    ? '; на '
    : ' и на ';
  return `на ${segments.join(separator)}`;
}

/** "Пн-Чт", "Пн, Ср, Пт", "Пн-Ср, Сб-Вс". */
function weekdaysText(mask: number): string {
  const days = WEEKDAY_NAMES.map((_, index) => (mask & (1 << index)) !== 0);
  const parts: string[] = [];
  let index = 0;
  while (index < 7) {
    if (!days[index]) {
      index += 1;
      continue;
    }
    let end = index;
    while (end + 1 < 7 && days[end + 1]) end += 1;
    if (end - index >= 2)
      parts.push(`${WEEKDAY_NAMES[index]}-${WEEKDAY_NAMES[end]}`);
    else
      for (let day = index; day <= end; day += 1)
        parts.push(WEEKDAY_NAMES[day]);
    index = end + 1;
  }
  return parts.join(', ');
}

function whenLine(input: PromotionConditionsInput): string | null {
  const everyDay = input.weekdaysMask === 0 || input.weekdaysMask === 127;
  if (everyDay && input.intervals.length === 0) return null;
  const days = everyDay ? 'Каждый день' : weekdaysText(input.weekdaysMask);
  if (input.intervals.length === 0) return days;
  const times = input.intervals.map(
    (interval) =>
      `с ${TimeUtils.minutesToHHmm(interval.startMinute)} до ${TimeUtils.minutesToHHmm(interval.endMinute)}`,
  );
  return `${days}, визиты с началом ${joinAnd(times)}`;
}

function parts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

function dayMonth(date: string): string {
  const { month, day } = parts(date);
  return `${day} ${MONTHS[month - 1]}`;
}

function fullDate(date: string): string {
  return `${dayMonth(date)} ${parts(date).year}`;
}

/** "1-31 декабря 2026", "1 ноября - 31 декабря 2026", "1 декабря 2026 - 10 января 2027". */
function dateRange(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  if (from === to) return fullDate(from);
  if (a.year !== b.year) return `${fullDate(from)} - ${fullDate(to)}`;
  if (a.month !== b.month) return `${dayMonth(from)} - ${fullDate(to)}`;
  return `${a.day}-${b.day} ${MONTHS[a.month - 1]} ${a.year}`;
}

function visitDatesLine(input: PromotionConditionsInput): string | null {
  const { visitFrom, visitTo } = input;
  if (visitFrom && visitTo) return dateRange(visitFrom, visitTo);
  if (visitFrom) return `С ${fullDate(visitFrom)}, без даты окончания`;
  if (visitTo) return `До ${fullDate(visitTo)}`;
  return null;
}

/** "3 часа", "7 дней", "90 минут". */
export function durationText(minutes: number): string {
  if (minutes > 0 && minutes % MINUTES_PER_DAY === 0) {
    const days = minutes / MINUTES_PER_DAY;
    return `${days} ${russianPlural(days, 'день', 'дня', 'дней')}`;
  }
  if (minutes > 0 && minutes % MINUTES_PER_HOUR === 0) {
    const hours = minutes / MINUTES_PER_HOUR;
    return `${hours} ${russianPlural(hours, 'час', 'часа', 'часов')}`;
  }
  return `${minutes} ${russianPlural(minutes, 'минута', 'минуты', 'минут')}`;
}

/** "Записаться можно с 1 по 30 ноября", "Записаться можно до 30 ноября". */
function bookingPeriodLine(input: PromotionConditionsInput): string | null {
  const { bookingFrom: from, bookingTo: to } = input;
  if (from && to) {
    const a = parts(from);
    const b = parts(to);
    if (a.year !== b.year) return `Записаться можно с ${fullDate(from)} по ${fullDate(to)}`;
    if (a.month !== b.month) return `Записаться можно с ${dayMonth(from)} по ${dayMonth(to)}`;
    return `Записаться можно с ${a.day} по ${b.day} ${MONTHS[a.month - 1]}`;
  }
  if (from) return `Записаться можно с ${dayMonth(from)}`;
  if (to) return `Записаться можно до ${dayMonth(to)}`;
  return null;
}

function durationParts(minutes: number): [number, 'day' | 'hour' | 'minute'] {
  if (minutes > 0 && minutes % MINUTES_PER_DAY === 0)
    return [minutes / MINUTES_PER_DAY, 'day'];
  if (minutes > 0 && minutes % MINUTES_PER_HOUR === 0)
    return [minutes / MINUTES_PER_HOUR, 'hour'];
  return [minutes, 'minute'];
}

/** After "не больше": "1 часа", "3 часов", "7 дней". */
function durationGenitive(minutes: number): string {
  const [count, unit] = durationParts(minutes);
  const [one, many] = {
    day: ['дня', 'дней'],
    hour: ['часа', 'часов'],
    minute: ['минуты', 'минут'],
  }[unit];
  return `${count} ${russianPlural(count, one, many, many)}`;
}

/** After "за": "1 день", "2 часа", "1 минуту". */
function durationAccusative(minutes: number): string {
  const [count, unit] = durationParts(minutes);
  return unit === 'minute'
    ? `${count} ${russianPlural(count, 'минуту', 'минуты', 'минут')}`
    : durationText(minutes);
}

function leadLines(input: PromotionConditionsInput): string[] {
  const lines: string[] = [];
  // maxLead: at most N left before the visit (last-minute windows); minLead: at least N
  // (booking in advance).
  if (input.maxLeadMinutes !== null)
    lines.push(
      `Если до визита не больше ${durationGenitive(input.maxLeadMinutes)}`,
    );
  if (input.minLeadMinutes !== null)
    lines.push(
      `При записи за ${durationAccusative(input.minLeadMinutes)} или раньше`,
    );
  return lines;
}

function clientLine(input: PromotionConditionsInput): string | null {
  if (input.clientFilter === PromotionClientFilter.NEW)
    return 'Для новых клиентов';
  if (input.clientFilter === PromotionClientFilter.BIRTHDAY) {
    const days = input.birthdayWindowDays ?? 0;
    if (days === 0) return 'В день рождения';
    return `В течение ${days} ${russianPlural(days, 'дня', 'дней', 'дней')} до и после дня рождения`;
  }
  return null;
}

function channelLine(input: PromotionConditionsInput): string | null {
  const online = input.channels.includes(PromotionChannel.ONLINE);
  const admin = input.channels.includes(PromotionChannel.ADMIN);
  if (online && !admin) return 'Только при онлайн-записи';
  if (admin && !online) return 'Только при записи через администратора';
  return null;
}

/** «Длительность от 3 часов»: the service line lasts at least this long. */
function durationLine(input: PromotionConditionsInput): string | null {
  if (input.minDurationMinutes === null) return null;
  return `Длительность от ${durationGenitive(input.minDurationMinutes)}`;
}

function minTotalLine(input: PromotionConditionsInput): string | null {
  if (input.minVisitTotal === null) return null;
  return `${productsOnly(input) ? 'При покупке' : 'При записи'} от ${money(input.minVisitTotal, input.currency)}`;
}

function limitLines(input: PromotionConditionsInput): string[] {
  const lines: string[] = [];
  if (input.usageLimitPerClient !== null) {
    const times = input.usageLimitPerClient;
    const period =
      LIMIT_PERIOD_TEXT[input.usageLimitPeriod ?? PromotionLimitPeriod.ALL_TIME];
    lines.push(
      times === 1
        ? `Один раз${period} на клиента`
        : `Не больше ${times} ${russianPlural(times, 'раза', 'раз', 'раз')}${period} на клиента`,
    );
  }
  if (input.usageLimitTotal !== null && input.usageCount !== null) {
    const left = Math.max(0, input.usageLimitTotal - input.usageCount);
    lines.push(`Осталось ${left} из ${input.usageLimitTotal}`);
  }
  return lines;
}

/** The conditions without the size and the minimum total, which the offer shows on their own. */
export function buildPromotionTerms(input: PromotionConditionsInput): string[] {
  return conditionLines(input, false);
}

/**
 * Conditions of a promotion as clients read them (docs/pricing-stage4-api.md, «Условия»):
 * one source for the cabinet, the booking page and the widget. Lines in a fixed order;
 * conditions that do not restrict anything are left out.
 */
export function buildPromotionConditions(
  input: PromotionConditionsInput,
): string[] {
  return [
    `${promotionSizeText(input)} ${promotionScopeText(input)}`,
    ...conditionLines(input, true),
  ];
}

function conditionLines(
  input: PromotionConditionsInput,
  withMinTotal: boolean,
): string[] {
  const lines: (string | null)[] = [
    whenLine(input),
    visitDatesLine(input),
    ...leadLines(input),
    bookingPeriodLine(input),
    clientLine(input),
    ...input.staffGroups.map((group) => `${group.title}: ${group.names.join(', ')}`),
    channelLine(input),
    durationLine(input),
    withMinTotal ? minTotalLine(input) : null,
    ...limitLines(input),
    PROMOTION_ONE_DISCOUNT_LINE,
  ];
  return lines.filter((line): line is string => line !== null && line !== '');
}

const dateOf = (date: Date | null): string | null =>
  date ? TimeUtils.dateOnlyStr(date) : null;

/** Conditions input of a stored promotion with the names the cabinet resolved. */
export function promotionConditionsInput(
  rule: PriceRuleRecord,
  names: {
    targets: readonly {
      type: PriceRuleTargetType;
      name: string | null;
      excluded: boolean;
    }[];
    staffGroups: readonly PromotionStaffGroup[];
    currency: string;
    usageCount: number | null;
  },
): PromotionConditionsInput {
  return {
    valueType: rule.valueType,
    value: MoneyUtils.format(rule.value),
    currency: names.currency,
    appliesToAllServices: rule.appliesToAllServices,
    appliesToAllProducts: rule.appliesToAllProducts,
    targets: [...names.targets],
    weekdaysMask: rule.weekdaysMask,
    intervals: rule.intervals,
    visitFrom: dateOf(rule.visitFrom),
    visitTo: dateOf(rule.visitTo),
    bookingFrom: dateOf(rule.bookingFrom),
    bookingTo: dateOf(rule.bookingTo),
    minLeadMinutes: rule.minLeadMinutes,
    maxLeadMinutes: rule.maxLeadMinutes,
    clientFilter: rule.clientFilter,
    birthdayWindowDays: rule.birthdayWindowDays,
    staffGroups: names.staffGroups.map((group) => ({ ...group, names: [...group.names] })),
    channels: rule.channels ?? [],
    minVisitTotal:
      rule.minVisitTotal === null ? null : MoneyUtils.format(rule.minVisitTotal),
    minDurationMinutes: rule.minDurationMinutes,
    usageLimitTotal: rule.usageLimitTotal,
    usageLimitPerClient: rule.usageLimitPerClient,
    usageLimitPeriod: rule.usageLimitPeriod,
    usageCount: names.usageCount,
  };
}
