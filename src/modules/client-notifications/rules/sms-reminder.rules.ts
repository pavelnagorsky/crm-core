import { BookingStatus, SmsReminderKind } from '@prisma/client';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import { SmsReminderRule } from '../interfaces/sms-reminder-rule.interface.js';
import { reminderSendAt, wallTimeOnDay } from './sms-night.rules.js';

const HOUR_MS = 60 * 60_000;
/** A DAYS_AT_TIME reminder lands at most one day earlier than its days. */
const DAY_MS = 24 * HOUR_MS;
/** The night shift moves a reminder at most 12.5 hours earlier (from 8:59 to 20:30 before). */
const NIGHT_SHIFT_MS = 13 * HOUR_MS;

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
  return wallTimeOnDay(startAt, -(rule.days ?? 0), rule.time ?? '00:00', timezone);
}

/** One reminder per moment of a visit: a moved visit gets new keys, a repeated run does not. */
export function reminderKey(startAt: Date, sendAt: Date): string {
  return `${startAt.toISOString()}|${sendAt.toISOString()}`;
}

/**
 * Reminders of a booking to send now, at most one per send moment (the first rule wins).
 * Skipped: not due yet, due before the booking was made, or the visit has started.
 */
export function dueReminders(
  booking: { startAt: Date; createdAt: Date },
  rules: SmsReminderRule[],
  timezone: string,
  now: Date,
): SmsReminderDue[] {
  if (booking.startAt <= now) return [];
  const due = new Map<number, SmsReminderDue>();
  for (const rule of rules) {
    const sendAt = reminderSendAt(
      reminderDue(booking.startAt, rule, timezone),
      timezone,
    );
    if (sendAt > now || sendAt < booking.createdAt) continue;
    if (due.has(sendAt.getTime())) continue;
    due.set(sendAt.getTime(), {
      sendAt,
      reminderKey: reminderKey(booking.startAt, sendAt),
    });
  }
  return [...due.values()];
}

/** How far ahead of a visit any of the rules can send: bounds the bookings the cron reads. */
export function reminderLeadMs(rules: SmsReminderRule[]): number {
  const leads = rules.map((rule) =>
    rule.kind === SmsReminderKind.HOURS_BEFORE
      ? (rule.hours ?? 0) * HOUR_MS
      : ((rule.days ?? 0) + 1) * DAY_MS,
  );
  return Math.max(0, ...leads) + NIGHT_SHIFT_MS;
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
