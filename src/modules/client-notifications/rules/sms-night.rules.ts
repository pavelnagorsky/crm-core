import { TimeUtils } from '../../../shared/time/time.utils.js';

/** Night of the location: no SMS goes to clients from 21:00 to 9:00. */
const NIGHT_START_MINUTES = 21 * 60;
const NIGHT_END_MINUTES = 9 * 60;
/** A reminder due at night goes out at 20:30 before that night. */
const REMINDER_EVENING = '20:30';
/** A booking message of the night waits for 9:00. */
const MORNING = '09:00';

export function isNight(at: Date, timezone: string): boolean {
  const minutes = TimeUtils.dateToMinutes(at, timezone);
  return minutes >= NIGHT_START_MINUTES || minutes < NIGHT_END_MINUTES;
}

/** When a reminder due at `due` goes out: the nearest 20:30 not later than `due` if `due` is at night. */
export function reminderSendAt(due: Date, timezone: string): Date {
  if (!isNight(due, timezone)) return due;
  const evening = TimeUtils.dateToMinutes(due, timezone) >= NIGHT_START_MINUTES;
  return wallTimeOnDay(due, evening ? 0 : -1, REMINDER_EVENING, timezone);
}

/** When a booking message of the moment `at` goes out: the next 9:00 if `at` is at night. */
export function eventSendAt(at: Date, timezone: string): Date {
  if (!isNight(at, timezone)) return at;
  const evening = TimeUtils.dateToMinutes(at, timezone) >= NIGHT_START_MINUTES;
  return wallTimeOnDay(at, evening ? 1 : 0, MORNING, timezone);
}

/** `time` ("HH:MM") of the location day `shiftDays` away from the day of `at`. */
export function wallTimeOnDay(
  at: Date,
  shiftDays: number,
  time: string,
  timezone: string,
): Date {
  const parts = TimeUtils.toZonedParts(at, timezone);
  const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  day.setUTCDate(day.getUTCDate() + shiftDays);
  const date = day.toISOString().slice(0, 10);
  return TimeUtils.localToUtc(`${date}T${time}:00`, timezone);
}
