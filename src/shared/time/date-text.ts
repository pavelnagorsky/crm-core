import { TimeUtils } from './time.utils.js';

const WEEKDAYS = [
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
  'воскресенье',
];

const SHORT_WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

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

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** «22 декабря», with the year when it is not the current year of the location: «3 ноября 2025». */
export function dayText(date: Date, timezone: string, now: Date): string {
  const parts = TimeUtils.toZonedParts(date, timezone);
  const year = TimeUtils.toZonedParts(now, timezone).year;
  const label = `${parts.day} ${MONTHS[parts.month - 1]}`;
  return parts.year === year ? label : `${label} ${parts.year}`;
}

/** A calendar day string `YYYY-MM-DD` as words: «22 декабря». */
export function calendarDayText(
  day: string,
  timezone: string,
  now: Date,
): string {
  const [year, month, date] = day.split('-').map(Number);
  const current = TimeUtils.toZonedParts(now, timezone).year;
  const label = `${date} ${MONTHS[month - 1]}`;
  return year === current ? label : `${label} ${year}`;
}

/** «вторник, 22 декабря» for a calendar day YYYY-MM-DD. */
export function weekdayDayText(
  day: string,
  timezone: string,
  now: Date,
): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = WEEKDAYS[TimeUtils.isoWeekday(year, month, date) - 1];
  return `${weekday}, ${calendarDayText(day, timezone, now)}`;
}

/** «сб 2 янв» for a calendar day YYYY-MM-DD. */
export function shortDayText(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = SHORT_WEEKDAYS[TimeUtils.isoWeekday(year, month, date) - 1];
  return `${weekday} ${date} ${MONTHS[month - 1].slice(0, 3)}`;
}

/** «15:00» in the location time zone. */
export function timeText(date: Date, timezone: string): string {
  const parts = TimeUtils.toZonedParts(date, timezone);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** «22 декабря, 15:00» in the location time zone. */
export function dateTimeText(date: Date, timezone: string, now: Date): string {
  return `${dayText(date, timezone, now)}, ${timeText(date, timezone)}`;
}

/** A period of calendar days with an exclusive end, as words: «1-30 ноября», «28 ноября - 3 декабря». */
export function periodText(
  from: string,
  toExclusive: string,
  timezone: string,
  now: Date,
): string {
  const last = TimeUtils.addDaysStr(toExclusive, -1);
  if (last === from) return calendarDayText(from, timezone, now);
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ly, lm] = last.split('-').map(Number);
  if (fy === ly && fm === lm)
    return `${fd}-${calendarDayText(last, timezone, now)}`;
  return `${calendarDayText(from, timezone, now)} - ${calendarDayText(last, timezone, now)}`;
}
