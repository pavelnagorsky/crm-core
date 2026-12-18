import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { MAX_UPCOMING_HOURS_OVERRIDES } from '../constants/location-hours.constants.js';
import { AuditHoursDay } from '../interfaces/audit-hours-day.interface.js';
import { AuditHoursOverride } from '../interfaces/audit-hours-override.interface.js';
import { HoursChange } from '../interfaces/hours-change.interface.js';
import { HoursDay } from '../interfaces/hours-day.interface.js';
import { HoursOverrideInput } from '../interfaces/hours-override-input.interface.js';
import { HoursOverride } from '../interfaces/hours-override.interface.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
/** The end of the day. The night hours stage lets close pass it. */
const DAY_END_MINUTE = 24 * 60;

function invalid(): never {
  throw new AppException(ErrorCode.LOCATION_HOURS_INVALID, HttpStatus.BAD_REQUEST);
}

/** Days as written («10:00»-«24:00») in minutes, by weekday; 400 LOCATION_HOURS_INVALID on a repeat or a bad range. */
export function hoursDaysFromInput(
  days: readonly { weekday: number; open: string; close: string }[],
): HoursDay[] {
  const parsed = days.map((day) => ({
    weekday: day.weekday,
    openMinute: TimeUtils.hhmmToMinutes(day.open),
    closeMinute: TimeUtils.hhmmToMinutes(day.close),
  }));
  if (new Set(parsed.map((day) => day.weekday)).size !== parsed.length) invalid();
  for (const day of parsed)
    if (
      !WEEKDAYS.includes(day.weekday as (typeof WEEKDAYS)[number]) ||
      day.openMinute >= day.closeMinute ||
      day.closeMinute > DAY_END_MINUTE
    )
      invalid();
  return parsed.sort((a, b) => a.weekday - b.weekday);
}

/**
 * Special hours as written, checked against the location's today: `dateTo` not before `dateFrom` and not in the past.
 */
export function hoursOverrideFromInput(
  input: {
    dateFrom: string;
    dateTo?: string | null;
    label?: string | null;
    days: readonly { weekday: number; open: string; close: string }[];
  },
  today: string,
): HoursOverrideInput {
  const dateTo = input.dateTo ?? null;
  if (dateTo !== null && (dateTo < input.dateFrom || dateTo < today)) invalid();
  return {
    dateFrom: input.dateFrom,
    dateTo,
    label: input.label?.trim() || null,
    days: hoursDaysFromInput(input.days),
  };
}

/** Special hours that have not ended by `today`: the limit counts these. */
export function isUpcomingOverride(
  override: { dateTo: string | null },
  today: string,
): boolean {
  return override.dateTo === null || override.dateTo >= today;
}

/** 400 LOCATION_HOURS_INVALID when one more upcoming special hours would pass the limit. */
export function assertOverrideRoom(upcomingOthers: number): void {
  if (upcomingOthers + 1 > MAX_UPCOMING_HOURS_OVERRIDES) invalid();
}

/** The hours after one edit, for the conflict check before it is saved. */
export function applyHoursChange(
  hours: LocationHours,
  change: HoursChange,
): LocationHours {
  if ('week' in change) return { ...hours, week: change.week };
  if ('deleteOverrideId' in change)
    return {
      ...hours,
      overrides: hours.overrides.filter(
        (override) => override.id !== change.deleteOverrideId,
      ),
    };
  const { id, ...input } = change.override;
  const existing = id
    ? hours.overrides.find((override) => override.id === id)
    : undefined;
  const draft: HoursOverride = {
    ...input,
    id: id ?? 'draft',
    // A new one is the newest; an edited one keeps its place.
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  };
  return {
    ...hours,
    overrides: [
      ...hours.overrides.filter((override) => override.id !== id),
      draft,
    ],
  };
}

/** All seven weekdays for the journal, closed ones with null times. */
export function auditHoursDays(days: readonly HoursDay[]): AuditHoursDay[] {
  return WEEKDAYS.map((weekday) => {
    const day = days.find((item) => item.weekday === weekday);
    return {
      weekday,
      open: day ? TimeUtils.minutesToHHmm(day.openMinute) : null,
      close: day ? TimeUtils.minutesToHHmm(day.closeMinute) : null,
    };
  });
}

export function auditHoursOverride(
  override: HoursOverrideInput,
): AuditHoursOverride {
  return {
    dateFrom: override.dateFrom,
    dateTo: override.dateTo,
    label: override.label,
    days: auditHoursDays(override.days),
    closed: override.days.length === 0,
  };
}
