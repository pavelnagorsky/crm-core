import { PerformerRow } from '../../notifications/interfaces/performer-row.interface.js';

const MONTHS = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

/** «4 дек» of a calendar day `YYYY-MM-DD`; «4 дек 2027» when it is not in the year of `now`. */
export function shortDayLabel(day: string, now = new Date()): string {
  const [year, month, date] = day.split('-').map(Number);
  const label = `${date} ${MONTHS[month - 1]}`;
  return year === now.getUTCFullYear() ? label : `${label} ${year}`;
}

/** «Ольга, Дмитрий»: the first names and how many are left out. */
export function namesLine(
  names: readonly string[],
  limit: number,
): { names: string; moreCount: number } {
  return {
    names: names.slice(0, limit).join(', '),
    moreCount: Math.max(0, names.length - limit),
  };
}

/** A link of an email to a CRM page. */
export function crmUrl(path: string, frontendDomain: string): string {
  return new URL(path, frontendDomain).toString();
}

/** «Сотрудник: Анна», «Стол: Пул 3»: the rows of a visit email; a kind with no names has no row. */
export function staffPerformerRows(
  data: { staffName?: string | null; resourceName?: string | null },
  resourceLabel: string,
): PerformerRow[] {
  const rows = [
    { label: 'Сотрудник', names: data.staffName ?? '' },
    { label: resourceLabel, names: data.resourceName ?? '' },
  ];
  return rows.filter((row) => row.names);
}
