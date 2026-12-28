import { BookingStatus, SmsReminderKind } from '@prisma/client';
import { BookingReminderMoment } from '../interfaces/booking-reminder-moment.interface.js';
import { ReminderChannelRule } from '../interfaces/reminder-channel-rule.interface.js';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import { SmsReminderRule } from '../interfaces/sms-reminder-rule.interface.js';
import { reminderSendAt, wallTimeOnDay } from './sms-night.rules.js';

const HOUR_MS = 60 * 60_000;

/** Bookings that get reminders: a request waiting for confirmation too. */
export const SMS_REMINDED_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

/** Reminders a location may have. */
export const SMS_REMINDERS_MAX = 3;
export const SMS_REMINDER_DAYS = [1, 2, 3] as const;
export const SMS_REMINDER_HOURS = [1, 2, 3, 6, 12] as const;
/** "00:00" to "23:30", every 30 minutes. */
export const SMS_REMINDER_TIMES: readonly string[] = Array.from(
  { length: 48 },
  (_, i) =>
    `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
);

/** The moment the reminder is due, before the night shift. */
export function reminderDue(
  startAt: Date,
  rule: SmsReminderRule,
  timezone: string,
): Date {
  if (rule.kind === SmsReminderKind.HOURS_BEFORE)
    return new Date(startAt.getTime() - (rule.hours ?? 0) * HOUR_MS);
  return wallTimeOnDay(
    startAt,
    -(rule.days ?? 0),
    rule.time ?? '00:00',
    timezone,
  );
}

/** One reminder per moment of a visit: a moved visit gets new keys, a repeated run does not. */
export function reminderKey(startAt: Date, sendAt: Date): string {
  return `${startAt.toISOString()}|${sendAt.toISOString()}`;
}

/**
 * Every moment a booking is reminded at, one per moment (the first rule wins), earliest first.
 * Skipped: due before the booking was made.
 */
export function reminderSchedule(
  booking: { startAt: Date; createdAt: Date },
  rules: SmsReminderRule[],
  timezone: string,
): SmsReminderDue[] {
  const moments = new Map<number, SmsReminderDue>();
  for (const rule of rules) {
    const sendAt = reminderSendAt(
      reminderDue(booking.startAt, rule, timezone),
      timezone,
    );
    if (sendAt < booking.createdAt || moments.has(sendAt.getTime())) continue;
    moments.set(sendAt.getTime(), {
      sendAt,
      reminderKey: reminderKey(booking.startAt, sendAt),
    });
  }
  return [...moments.values()].sort(
    (a, b) => a.sendAt.getTime() - b.sendAt.getTime(),
  );
}

/** Reminders of a booking to send now: their moment has come and the visit has not started. */
export function dueReminders(
  booking: { startAt: Date; createdAt: Date },
  rules: SmsReminderRule[],
  timezone: string,
  now: Date,
): SmsReminderDue[] {
  if (booking.startAt <= now) return [];
  return reminderSchedule(booking, rules, timezone).filter(
    (reminder) => reminder.sendAt <= now,
  );
}

/**
 * Of the due ones, those from the planned reminder on. A moment that was past before anything was planned (the visit
 * was moved closer, the salon added a reminder) is not made up for. An unknown key: the plan is out of date.
 */
export function fromPlanned(
  due: SmsReminderDue[],
  plannedKey: string,
): SmsReminderDue[] {
  const first = due.findIndex(({ reminderKey: key }) => key === plannedKey);
  return first < 0 ? [] : due.slice(first);
}

/**
 * The next reminder to plan: the earliest one ahead whose key is not in `skip` (keys of this booking already sent or
 * given up).
 */
export function nextReminder(
  booking: { startAt: Date; createdAt: Date },
  rules: SmsReminderRule[],
  timezone: string,
  skip: ReadonlySet<string>,
  now: Date,
): SmsReminderDue | null {
  if (booking.startAt <= now) return null;
  return (
    reminderSchedule(booking, rules, timezone).find(
      (reminder) => reminder.sendAt > now && !skip.has(reminder.reminderKey),
    ) ?? null
  );
}

/** The channels a reminder goes by: those of every rule that falls on its moment. */
export function withChannels(
  reminder: SmsReminderDue,
  booking: { startAt: Date; createdAt: Date },
  rules: ReminderChannelRule[],
  timezone: string,
): BookingReminderMoment {
  const isOn = (channel: 'enabled' | 'telegram') =>
    reminderSchedule(
      booking,
      rules.filter((rule) => rule[channel]),
      timezone,
    ).some(({ reminderKey: key }) => key === reminder.reminderKey);
  return { ...reminder, sms: isOn('enabled'), telegram: isOn('telegram') };
}

/** Two rules that remind at the same moment. */
export function sameReminder(a: SmsReminderRule, b: SmsReminderRule): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === SmsReminderKind.HOURS_BEFORE
    ? a.hours === b.hours
    : a.days === b.days && a.time === b.time;
}

export function hasDuplicateReminders(rules: SmsReminderRule[]): boolean {
  return rules.some((rule, i) =>
    rules.slice(i + 1).some((other) => sameReminder(rule, other)),
  );
}
