import { MailingFutureBookingFilter } from '../enums/mailing-future-booking-filter.enum.js';
import { MailingAudienceNames } from '../interfaces/mailing-audience-names.interface.js';
import { MailingCampaignFilters } from '../interfaces/mailing-campaign-filters.interface.js';

const MONTHS_IN = [
  'январе',
  'феврале',
  'марте',
  'апреле',
  'мае',
  'июне',
  'июле',
  'августе',
  'сентябре',
  'октябре',
  'ноябре',
  'декабре',
];

/** The filters of a mailing with no filter: every client with a visit. */
export const MAILING_NO_FILTERS: MailingCampaignFilters = {
  locationIds: [],
  staffIds: [],
  serviceIds: [],
  lastVisitFrom: null,
  lastVisitTo: null,
  futureBooking: MailingFutureBookingFilter.ANY,
  birthMonth: null,
  levelIds: [],
  bonusesExpiring: false,
  abonementEnding: false,
};

/** The filters as stored: only the known fields, lists without repeats, absent values as null. */
export function normalizedCampaignFilters(filters: MailingCampaignFilters): MailingCampaignFilters {
  const unique = (ids: readonly string[]) => [...new Set(ids)];
  return {
    locationIds: unique(filters.locationIds),
    staffIds: unique(filters.staffIds),
    serviceIds: unique(filters.serviceIds),
    lastVisitFrom: filters.lastVisitFrom ?? null,
    lastVisitTo: filters.lastVisitTo ?? null,
    futureBooking: filters.futureBooking,
    birthMonth: filters.birthMonth ?? null,
    levelIds: unique(filters.levelIds),
    bonusesExpiring: filters.bonusesExpiring,
    abonementEnding: filters.abonementEnding,
  };
}

/**
 * The field of the filters that cannot be used, null when they can: ids outside the brand, a
 * level filter without the bonus program, a last visit range that ends before it starts.
 */
export function campaignFiltersProblem(
  filters: MailingCampaignFilters,
  known: {
    locationIds: ReadonlySet<string>;
    staffIds: ReadonlySet<string>;
    serviceIds: ReadonlySet<string>;
    levelIds: ReadonlySet<string> | null;
    abonements: boolean;
  },
): string | null {
  if (filters.locationIds.some((id) => !known.locationIds.has(id))) return 'filters.locationIds';
  if (filters.staffIds.some((id) => !known.staffIds.has(id))) return 'filters.staffIds';
  if (filters.serviceIds.some((id) => !known.serviceIds.has(id))) return 'filters.serviceIds';
  if (filters.levelIds.length && !filters.levelIds.every((id) => known.levelIds?.has(id)))
    return 'filters.levelIds';
  if (filters.bonusesExpiring && known.levelIds === null) return 'filters.bonusesExpiring';
  if (filters.abonementEnding && !known.abonements) return 'filters.abonementEnding';
  if (filters.lastVisitFrom && filters.lastVisitTo && filters.lastVisitFrom > filters.lastVisitTo)
    return 'filters.lastVisitTo';
  return null;
}

/**
 * The audience line of a one-off mailing (docs/mailings-api.md, section 3.6): «Все клиенты»,
 * «Филиал «Центр» · последний визит до 01.09». A date shows its year only when it is not
 * `currentYear`.
 */
export function campaignAudienceLabel(
  filters: MailingCampaignFilters,
  names: MailingAudienceNames,
  currentYear: number,
): string {
  const parts: string[] = [];
  const list = (ids: readonly string[], map: ReadonlyMap<string, string>, quote: boolean) =>
    ids.map((id) => map.get(id) ?? '').filter(Boolean).map((name) => (quote ? `«${name}»` : name)).join(', ');

  if (filters.locationIds.length)
    parts.push(
      `${filters.locationIds.length === 1 ? 'филиал' : 'филиалы'} ${list(filters.locationIds, names.locations, true)}`,
    );
  if (filters.staffIds.length)
    parts.push(
      `${filters.staffIds.length === 1 ? 'сотрудник' : 'сотрудники'} ${list(filters.staffIds, names.staff, false)}`,
    );
  if (filters.serviceIds.length)
    parts.push(
      `${filters.serviceIds.length === 1 ? 'услуга' : 'услуги'} ${list(filters.serviceIds, names.services, true)}`,
    );
  const day = (value: string) => shortDate(value, currentYear);
  if (filters.lastVisitFrom && filters.lastVisitTo)
    parts.push(`последний визит с ${day(filters.lastVisitFrom)} по ${day(filters.lastVisitTo)}`);
  else if (filters.lastVisitFrom) parts.push(`последний визит с ${day(filters.lastVisitFrom)}`);
  else if (filters.lastVisitTo) parts.push(`последний визит до ${day(filters.lastVisitTo)}`);
  if (filters.futureBooking === MailingFutureBookingFilter.YES) parts.push('есть будущая запись');
  if (filters.futureBooking === MailingFutureBookingFilter.NO) parts.push('нет будущей записи');
  if (filters.birthMonth) parts.push(`день рождения в ${MONTHS_IN[filters.birthMonth - 1]}`);
  if (filters.levelIds.length)
    parts.push(
      `${filters.levelIds.length === 1 ? 'уровень' : 'уровни'} ${list(filters.levelIds, names.levels, true)}`,
    );
  if (filters.bonusesExpiring) parts.push('бонусы сгорают');
  if (filters.abonementEnding) parts.push('абонемент заканчивается');

  if (!parts.length) return 'Все клиенты';
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function shortDate(value: string, currentYear: number): string {
  const [year, month, day] = value.split('-');
  return Number(year) === currentYear ? `${day}.${month}` : `${day}.${month}.${year}`;
}
