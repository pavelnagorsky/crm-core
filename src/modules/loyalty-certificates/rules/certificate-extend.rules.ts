import { HttpStatus } from '@nestjs/common';
import { addYears, format } from 'date-fns';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CERTIFICATE_EXTEND_MAX_YEARS } from '../constants/loyalty-certificates.constants.js';

/** "YYYY-MM-DD" plus whole years; 29 February goes to 28 February in a common year. */
export function addYearsToDay(day: string, years: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return format(addYears(new Date(year, month - 1, date), years), 'yyyy-MM-dd');
}

/**
 * The new last day of an extension, against today in the account zone: not before today (an
 * extension that leaves the certificate expired is pointless, 400 CERTIFICATE_EXTEND_NOT_LATER)
 * and not more than 3 years ahead (400 VALIDATION_ERROR on `validUntil`). Later than the
 * current day is the ledger's check, under the lock.
 */
export function assertExtendTarget(validUntil: string, today: string): void {
  if (validUntil < today)
    throw new AppException(
      ErrorCode.CERTIFICATE_EXTEND_NOT_LATER,
      HttpStatus.BAD_REQUEST,
    );
  if (validUntil > addYearsToDay(today, CERTIFICATE_EXTEND_MAX_YEARS))
    throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
      {
        field: 'validUntil',
        error: `validUntil must be within ${CERTIFICATE_EXTEND_MAX_YEARS} years from today`,
      },
    ]);
}
