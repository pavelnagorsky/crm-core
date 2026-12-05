import { HttpStatus } from '@nestjs/common';
import { differenceInCalendarDays } from 'date-fns';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { AbonementFreezeEndPlan } from '../interfaces/abonement-freeze-end-plan.interface.js';
import { AbonementFreezeState } from '../interfaces/abonement-freeze-state.interface.js';

/**
 * Freeze rules of an abonement (docs/loyalty-stage3-api.md, section 7, «Заморозка»). Days are
 * calendar days "YYYY-MM-DD" of the account zone; a freeze moves the last day by its days.
 */

function invalid(field: string, error: string): AppException {
  return new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
    { field, error },
  ]);
}

/** Days from `from` to `to` inclusive; 0 when `to` is the day before `from`. */
export function inclusiveDays(from: string, to: string): number {
  return (
    differenceInCalendarDays(TimeUtils.dateOnly(to), TimeUtils.dateOnly(from)) +
    1
  );
}

/** Freezes that count against the limits: a cancelled one (0 days) does not. */
export function freezeUsage(state: Pick<AbonementFreezeState, 'freezes'>): {
  usedTimes: number;
  usedDays: number;
} {
  const counted = state.freezes.filter((freeze) => freeze.days > 0);
  return {
    usedTimes: counted.length,
    usedDays: counted.reduce((sum, freeze) => sum + freeze.days, 0),
  };
}

/**
 * Checks a new freeze `startDate`..`endDate` and returns its days. In order: closed (409
 * ABONEMENT_CLOSED), not started (409 ABONEMENT_NOT_STARTED), no freeze (409
 * ABONEMENT_FREEZE_DISABLED), dates (400: start before today or after the last day, end before
 * start), overlap with another freeze (409 ABONEMENT_FREEZE_OVERLAP), times (409
 * ABONEMENT_FREEZE_LIMIT `{ usedTimes, maxTimes }`), days (409 ABONEMENT_FREEZE_DAYS_LIMIT
 * `{ usedDays, maxDays, left }`).
 */
export function assertCanFreeze(
  state: AbonementFreezeState,
  startDate: string,
  endDate: string,
  today: string,
): number {
  if (state.status !== LoyaltyAccountStatus.ACTIVE)
    throw new AppException(ErrorCode.ABONEMENT_CLOSED, HttpStatus.CONFLICT);
  if (!state.validFrom || !state.validUntil)
    throw new AppException(
      ErrorCode.ABONEMENT_NOT_STARTED,
      HttpStatus.CONFLICT,
    );
  if (state.freezeMaxTimes <= 0)
    throw new AppException(
      ErrorCode.ABONEMENT_FREEZE_DISABLED,
      HttpStatus.CONFLICT,
    );
  if (startDate < today)
    throw invalid('startDate', 'startDate must not be before today');
  if (startDate > state.validUntil)
    throw invalid(
      'startDate',
      'startDate must not be after the last valid day',
    );
  if (endDate < startDate)
    throw invalid('endDate', 'endDate must not be before startDate');
  const overlaps = state.freezes.some(
    (freeze) =>
      freeze.days > 0 &&
      freeze.startDate <= endDate &&
      freeze.endDate >= startDate,
  );
  if (overlaps)
    throw new AppException(
      ErrorCode.ABONEMENT_FREEZE_OVERLAP,
      HttpStatus.CONFLICT,
    );
  const { usedTimes, usedDays } = freezeUsage(state);
  if (usedTimes >= state.freezeMaxTimes)
    throw new AppException(
      ErrorCode.ABONEMENT_FREEZE_LIMIT,
      HttpStatus.CONFLICT,
      {
        usedTimes,
        maxTimes: state.freezeMaxTimes,
      },
    );
  const days = inclusiveDays(startDate, endDate);
  if (usedDays + days > state.freezeMaxDays)
    throw new AppException(
      ErrorCode.ABONEMENT_FREEZE_DAYS_LIMIT,
      HttpStatus.CONFLICT,
      {
        usedDays,
        maxDays: state.freezeMaxDays,
        left: Math.max(0, state.freezeMaxDays - usedDays),
      },
    );
  return days;
}

/**
 * Early end of a freeze: the new end is not before the day before its start (that cancels a
 * freeze that has not begun: 0 days, not counted in the limits) and not after its current end.
 * The last day moves back by the days not used.
 */
export function planFreezeEnd(
  freeze: { startDate: string; endDate: string; days: number },
  endDate: string,
): AbonementFreezeEndPlan {
  if (endDate < TimeUtils.addDaysStr(freeze.startDate, -1))
    throw invalid(
      'endDate',
      'endDate must not be before the day before the freeze start',
    );
  if (endDate > freeze.endDate)
    throw invalid(
      'endDate',
      'endDate must not be after the current freeze end',
    );
  const days = inclusiveDays(freeze.startDate, endDate);
  return { endDate, days, shiftDays: days - freeze.days };
}
