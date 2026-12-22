import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { calendarDayText } from '../../format/date-text.js';

const WEEKDAYS = [
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
  'воскресенье',
];

const WEEKDAYS_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

function weekdayIndex(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return TimeUtils.isoWeekday(year, month, date) - 1;
}

/** «вторник, 22 декабря» for a calendar day YYYY-MM-DD. */
export function weekdayDayText(
  day: string,
  timezone: string,
  now: Date,
): string {
  return `${WEEKDAYS[weekdayIndex(day)]}, ${calendarDayText(day, timezone, now)}`;
}

/** «вт 22 декабря» for a calendar day YYYY-MM-DD, for dense lists. */
export function shortWeekdayDayText(
  day: string,
  timezone: string,
  now: Date,
): string {
  return `${WEEKDAYS_SHORT[weekdayIndex(day)]} ${calendarDayText(day, timezone, now)}`;
}

/** «10:00-19:00» from minutes of a working day; past midnight wraps: «22:00-02:00». */
export function minutesRangeText(
  startMinute: number,
  endMinute: number,
): string {
  return `${TimeUtils.minutesToHHmm(startMinute % 1440)}-${TimeUtils.minutesToHHmm(endMinute % 1440)}`;
}

/** «45 мин», «1 ч», «1 ч 30 мин». */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} мин`;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}
