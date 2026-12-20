/** «по четвергам», by ISO weekday 1..7. */
const DATIVE_PLURAL = [
  'понедельникам',
  'вторникам',
  'средам',
  'четвергам',
  'пятницам',
  'субботам',
  'воскресеньям',
];
const SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const DAYS_IN_WEEK = 7;

/** `{days}` of an SMS: «по четвергам», «вт, чт», «каждый день». */
export function seriesDaysShort(weekdays: readonly number[]): string {
  const days = sorted(weekdays);
  if (days.length === DAYS_IN_WEEK) return 'каждый день';
  return days.length === 1
    ? `по ${DATIVE_PLURAL[days[0] - 1]}`
    : days.map((day) => SHORT[day - 1]).join(', ');
}

/** The days in an email: «по понедельникам, средам и пятницам», «каждый день». */
export function seriesDaysLong(weekdays: readonly number[]): string {
  const days = sorted(weekdays);
  if (days.length === DAYS_IN_WEEK) return 'каждый день';
  const names = days.map((day) => DATIVE_PLURAL[day - 1]);
  const last = names.pop();
  return `по ${names.length ? `${names.join(', ')} и ${last}` : last}`;
}

/** «17.12», or «17.12 по 04.03» for a series with a last day (YYYY-MM-DD). */
export function seriesTermShort(from: string, endsOn: string | null): string {
  if (!endsOn) return from;
  const [, month, day] = endsOn.split('-');
  return `${from} по ${day}.${month}`;
}

function sorted(weekdays: readonly number[]): number[] {
  return [...new Set(weekdays)].sort((a, b) => a - b);
}
