import { SmsBalance } from '../../../shared/sms/interfaces/sms-balance.interface.js';

/** The average use is taken over this many days. */
export const SMS_USAGE_DAYS = 30;
/** Staff hear about a balance that lasts fewer days. */
export const SMS_LOW_BALANCE_DAYS = 7;

/**
 * Whole days the balance lasts at the average use of the last 30 days, at least 0; null when
 * unknown: the service did not answer or does not count messages, or nothing was sent. A
 * money-only balance needs the price of a message, which the log does not keep, so it is null too.
 */
export function smsDaysLeft(
  balance: SmsBalance | null,
  sentSegments: number,
): number | null {
  if (!balance || balance.sms === null || sentSegments <= 0) return null;
  const perDay = sentSegments / SMS_USAGE_DAYS;
  return Math.max(0, Math.floor(balance.sms / perDay));
}

/** Snapshots are kept this many days; older ones are purged by the daily check. */
export const SMS_SNAPSHOT_KEEP_DAYS = 45;
/** The use is read from the drops of the last 30 days. */
export const SMS_SNAPSHOT_WINDOW_DAYS = 30;
/** Fewer snapshots in the window tell too little about the use. */
export const SMS_SNAPSHOT_MIN_COUNT = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The balance the service reported on a UTC day. */
export interface SmsBalanceSnapshotPoint {
  day: Date;
  credits: number;
}

/** UTC midnight of the day of `date`: the key of a snapshot. */
export function utcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** UTC midnight `days` days before the day of `date`. */
export function utcDayBefore(date: Date, days: number): Date {
  return new Date(utcDay(date).getTime() - days * DAY_MS);
}

/**
 * Whole days the credits last at the average daily drop of the snapshots, at least 0; null when
 * unknown: fewer than 7 snapshots or no drop. Only drops count: a rise is a top-up. Each pair of
 * neighbouring snapshots adds its drop and the days between them, so a missed day does not
 * inflate the use.
 */
export function creditsDaysLeft(
  credits: number,
  snapshots: SmsBalanceSnapshotPoint[],
): number | null {
  if (snapshots.length < SMS_SNAPSHOT_MIN_COUNT) return null;
  const sorted = [...snapshots].sort(
    (a, b) => a.day.getTime() - b.day.getTime(),
  );
  let dropped = 0;
  let days = 0;
  for (let i = 1; i < sorted.length; i++) {
    dropped += Math.max(0, sorted[i - 1].credits - sorted[i].credits);
    days += Math.round(
      (sorted[i].day.getTime() - sorted[i - 1].day.getTime()) / DAY_MS,
    );
  }
  if (days <= 0 || dropped <= 0) return null;
  return Math.max(0, Math.floor(credits / (dropped / days)));
}
