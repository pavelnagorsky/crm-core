import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CERTIFICATE_EXPIRING_NOTICE_HOUR } from '../constants/loyalty-certificates.constants.js';

/** `40.00 BYN`: an amount of a certificate in a notice. */
export function certificateAmountLabel(
  amount: Prisma.Decimal | string,
  currency: string,
): string {
  return `${MoneyUtils.format(amount)} ${currency}`;
}

/** `24.05.2027` from a day or a date-only value. */
export function certificateDayLabel(day: string | Date): string {
  const text = typeof day === 'string' ? day : TimeUtils.dateOnlyStr(day);
  const [year, month, date] = text.split('-');
  return `${date}.${month}.${year}`;
}

/** The expiring notice goes from 12:00 of the account zone, not earlier in the day. */
export function isExpiringNoticeTime(now: Date, timezone: string): boolean {
  return (
    TimeUtils.toZonedParts(now, timezone).hour >= CERTIFICATE_EXPIRING_NOTICE_HOUR
  );
}
