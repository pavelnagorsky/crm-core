import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { StaffWeekSummaryNotificationData } from '../../notifications/interfaces/staff-week-summary-notification-data.interface.js';
import { WeekSummaryChange } from '../../notifications/interfaces/week-summary-change.interface.js';
import { WeekSummaryRevenue } from '../../notifications/interfaces/week-summary-revenue.interface.js';
import { WeekSummaryLetter } from '../interfaces/week-summary-letter.interface.js';
import { WeekSummaryLoad } from '../interfaces/week-summary-load.interface.js';
import { WeekSummaryLocation } from '../interfaces/week-summary-location.interface.js';

/** People named in the letter; the rest are a number. */
export const WEEK_SUMMARY_STAFF = 5;

/** Neither a visit nor a sale in any of the locations: there is nothing to tell. */
export function isEmptyWeek(locations: readonly WeekSummaryLocation[]): boolean {
  return locations.every((item) => item.visits === 0 && item.revenue.isZero());
}

/** The letter in numbers and labels; the template only lays them out. */
export function weekSummaryData(
  letter: WeekSummaryLetter,
): StaffWeekSummaryNotificationData {
  const { locations } = letter;
  const [first] = locations;
  const only = locations.length === 1 ? first : null;
  const total = (pick: (item: WeekSummaryLocation) => number) =>
    locations.reduce((sum, item) => sum + pick(item), 0);
  const visits = total((item) => item.visits);
  const visitsDelta = locations.every((item) => item.previous)
    ? visits - total((item) => item.previous?.visits ?? 0)
    : 0;
  const staff = only?.staff ?? [];
  const url = (path: string) =>
    new URL(`/app/locations/${path}`, letter.frontendDomain).toString();
  return {
    recipientEmail: letter.recipientEmail,
    brandId: letter.brandId,
    brandName: letter.brandName,
    locationId: only?.locationId ?? null,
    locationName: only && letter.severalLocations ? only.name : null,
    locationCount: locations.length,
    periodLabel: letter.periodLabel,
    revenues: revenues(locations),
    visits,
    visitsChange: visitsDelta
      ? `${visitsDelta > 0 ? '+' : ''}${visitsDelta}`
      : null,
    visitsGrew: visitsDelta > 0,
    load: only && loadPercent([only.load]),
    newClients: total((item) => item.newClients),
    cancelled: total((item) => item.cancelled),
    noShow: total((item) => item.noShow),
    staffTitle: capitalizeTerm(first.staffTerm),
    staff: staff.slice(0, WEEK_SUMMARY_STAFF).map(({ name, revenue }) => ({
      name,
      revenue: money(revenue, first.currency),
    })),
    moreStaff: Math.max(0, staff.length - WEEK_SUMMARY_STAFF),
    locations: only
      ? []
      : locations.map((item) => ({
          name: item.name,
          url: url(`${item.locationId}/analytics`),
          revenue: money(item.revenue, item.currency),
          visits: item.visits,
          load: loadPercent([item.load]),
        })),
    aheadBookings: total((item) => item.ahead.bookings),
    aheadLoad: loadPercent(locations.map((item) => item.ahead.load)),
    analyticsUrl: only && url(`${only.locationId}/analytics`),
    settingsUrl: url(`${first.locationId}/notifications?tab=mine`),
  };
}

/** Whole percent of the working time taken; null when there is none. */
export function loadPercent(loads: readonly WeekSummaryLoad[]): number | null {
  const capacity = loads.reduce((sum, item) => sum + item.capacityMinutes, 0);
  const booked = loads.reduce((sum, item) => sum + item.bookedMinutes, 0);
  return capacity > 0 ? Math.round((booked / capacity) * 100) : null;
}

/** Null when there was no revenue to compare with. */
export function revenueChange(
  current: Prisma.Decimal,
  previous: Prisma.Decimal,
): WeekSummaryChange | null {
  if (previous.lte(0)) return null;
  const percent = current
    .minus(previous)
    .div(previous)
    .mul(100)
    .toDecimalPlaces(0)
    .toNumber();
  if (percent === 0) return { direction: 'SAME', percent: 0 };
  return {
    direction: percent > 0 ? 'MORE' : 'LESS',
    percent: Math.abs(percent),
  };
}

/** One entry for each currency, in the order of the locations. */
function revenues(
  locations: readonly WeekSummaryLocation[],
): WeekSummaryRevenue[] {
  const currencies = [...new Set(locations.map((item) => item.currency))];
  return currencies.map((currency) => {
    const own = locations.filter((item) => item.currency === currency);
    const revenue = sum(own.map((item) => item.revenue));
    const visits = own.reduce((count, item) => count + item.visits, 0);
    return {
      amount: money(revenue, currency),
      change: own.every((item) => item.previous)
        ? revenueChange(
            revenue,
            sum(own.flatMap((item) => item.previous?.revenue ?? [])),
          )
        : null,
      avgCheck: visits ? money(revenue.div(visits), currency) : null,
    };
  });
}

function sum(values: readonly Prisma.Decimal[]): Prisma.Decimal {
  return values.reduce(
    (total, value) => total.plus(value),
    MoneyUtils.decimal(0),
  );
}

function money(amount: Prisma.Decimal, currency: string): string {
  return MoneyUtils.formatCurrency(MoneyUtils.format(amount), currency);
}
