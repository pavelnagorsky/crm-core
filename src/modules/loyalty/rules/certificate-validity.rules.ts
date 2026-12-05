import { addDays, addMonths, format, subDays } from 'date-fns';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CERTIFICATE_EXPIRING_DAYS } from '../constants/loyalty.constants.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';

/** A calendar day "YYYY-MM-DD" as a local Date, for calendar arithmetic only. */
function calendarDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

/**
 * Last valid day "YYYY-MM-DD", inclusive: the sale day in the location zone plus the term,
 * minus one day. Months go through date-fns addMonths, which clamps to the month end:
 * 25.11.2026 + 6 months is 24.05.2027, 31.08.2026 + 6 months is 27.02.2027.
 */
export function certificateValidUntil(
  issuedAt: Date,
  timezone: string,
  value: number,
  unit: ValidityUnit,
): string {
  return validUntilFrom(
    TimeUtils.zonedDateStr(issuedAt, timezone),
    value,
    unit,
  );
}

/**
 * Last valid day "YYYY-MM-DD" of a term starting on `startDay` (included): the start plus the
 * term, minus one day, months clamped as in `certificateValidUntil`. An abonement started on
 * 1 March for 30 days lasts until 30 March.
 */
export function validUntilFrom(
  startDay: string,
  value: number,
  unit: ValidityUnit,
): string {
  const start = calendarDay(startDay);
  const end =
    unit === ValidityUnit.MONTH
      ? addMonths(start, value)
      : addDays(start, value);
  return format(subDays(end, 1), 'yyyy-MM-dd');
}

/** Today "YYYY-MM-DD" in the account zone. */
export function certificateToday(now: Date, timezone: string): string {
  return TimeUtils.zonedDateStr(now, timezone);
}

/**
 * The account is past its last day on `day` ("YYYY-MM-DD"). An abonement whose term has not
 * started has no last day yet and is not.
 */
export function isPastValidity(validUntil: Date | null, day: string): boolean {
  return validUntil !== null && TimeUtils.dateOnlyStr(validUntil) < day;
}

/**
 * The account is past its last day at the moment `at`, in its own zone. An account without a zone
 * (no sale: a bonus account) has no last day of its own and is not.
 */
export function isPastValidityAt(
  account: { validUntil: Date | null; timezone: string | null },
  at: Date,
): boolean {
  return (
    account.timezone !== null &&
    isPastValidity(account.validUntil, certificateToday(at, account.timezone))
  );
}

/**
 * Date of a journal line of the account: never before its ISSUE. A visit of a past day paid
 * with a certificate sold later gets its REDEEM (and REDEEM_REVERSAL) at the sale moment. An
 * account without a sale has no such bound.
 */
export function certificateEntryDate(
  account: { issuedAt: Date | null },
  occurredAt: Date,
): Date {
  return account.issuedAt && occurredAt < account.issuedAt
    ? account.issuedAt
    : occurredAt;
}

/**
 * Date of an EXPIRE line of the expiry job: `dayAfter` (the start of the day after the last
 * valid day in the account zone), but not before the latest line of the journal. Money
 * credited after that day burns when it came, so a closed period stays as it was.
 */
export function certificateExpiryDate(
  dayAfter: Date,
  latestEntryAt: Date | null,
): Date {
  return notBeforeLatestEntry(dayAfter, latestEntryAt);
}

/** `at`, or the latest line of the journal when that is later: no line is dated before another. */
export function notBeforeLatestEntry(
  at: Date,
  latestEntryAt: Date | null,
): Date {
  return latestEntryAt && latestEntryAt > at ? latestEntryAt : at;
}

/**
 * «Истекает» of a certificate or an abonement: ACTIVE and validUntil at most 14 days from today
 * in the account zone. An abonement whose term has not started is not.
 */
export function isAccountExpiringSoon(
  account: {
    status: LoyaltyAccountStatus;
    validUntil: Date | null;
    timezone: string;
  },
  now: Date,
): boolean {
  if (account.status !== LoyaltyAccountStatus.ACTIVE || !account.validUntil)
    return false;
  const limit = TimeUtils.addDaysStr(
    certificateToday(now, account.timezone),
    CERTIFICATE_EXPIRING_DAYS,
  );
  return TimeUtils.dateOnlyStr(account.validUntil) <= limit;
}
