import { HttpStatus } from '@nestjs/common';
import { DurationMode } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  LINE_MAX_MINUTES,
  LINE_MINUTES_STEP,
} from '../constants/line-duration.constants.js';
import { LineDurationChannel } from '../enums/line-duration-channel.enum.js';
import { ServiceDuration } from '../interfaces/service-duration.interface.js';

function invalidDuration(): never {
  throw new AppException(
    ErrorCode.BOOKING_DURATION_INVALID,
    HttpStatus.BAD_REQUEST,
  );
}

/**
 * The service time of a line without the buffer (docs/resources-rental-tech.md, 5.1). FIXED - the catalog length,
 * another one is an error; RANGE online - on the min-max-step grid; RANGE in the cabinet - a multiple of 5 up to
 * 24 hours; nothing requested - the default length of the service.
 */
export function lineDuration(
  service: ServiceDuration,
  requested: number | null | undefined,
  channel: LineDurationChannel,
): number {
  if (requested === null || requested === undefined)
    return service.durationMinutes;
  if (service.durationMode === DurationMode.FIXED) {
    if (requested !== service.durationMinutes) invalidDuration();
    return requested;
  }
  if (!Number.isInteger(requested)) invalidDuration();
  if (channel === LineDurationChannel.CABINET) return cabinetDuration(requested);
  const min = service.durationMinMinutes!;
  const max = service.durationMaxMinutes!;
  const step = service.durationStepMinutes!;
  if (requested < min || requested > max || (requested - min) % step !== 0)
    invalidDuration();
  return requested;
}

/**
 * A length the cabinet sets for an hourly line, a custom time one included: a multiple of 5 up to 24 hours.
 */
export function cabinetDuration(minutes: number): number {
  if (
    !Number.isInteger(minutes) ||
    minutes < LINE_MINUTES_STEP ||
    minutes > LINE_MAX_MINUTES ||
    minutes % LINE_MINUTES_STEP !== 0
  )
    invalidDuration();
  return minutes;
}

/**
 * Lengths a request chose for hourly lines, by key (a service of a new visit, an item of a saved
 * one), each checked by `lineDuration` (docs/resources-rental-tech.md, 8.6). A key named twice,
 * unknown or not hourly is 400 BOOKING_DURATION_INVALID: there is no "0 for a fixed one".
 */
export function chosenDurations(
  lines: ReadonlyMap<string, ServiceDuration>,
  requested: readonly { key: string; minutes: number }[] | undefined,
  channel: LineDurationChannel,
): Map<string, number> {
  const chosen = new Map<string, number>();
  for (const { key, minutes } of requested ?? []) {
    const service = lines.get(key);
    if (
      !service ||
      service.durationMode !== DurationMode.RANGE ||
      chosen.has(key)
    )
      invalidDuration();
    chosen.set(key, lineDuration(service, minutes, channel));
  }
  return chosen;
}

/**
 * People on one line of a service (docs/resources-rental-tech.md, 6): 1 without guests, up to
 * peopleMax with them. Else 400 BOOKING_PEOPLE_INVALID.
 */
export function assertPeopleAllowed(
  people: number,
  peopleMax: number | null,
): void {
  if (!Number.isInteger(people) || people < 1 || people > (peopleMax ?? 1))
    throw new AppException(
      ErrorCode.BOOKING_PEOPLE_INVALID,
      HttpStatus.BAD_REQUEST,
    );
}
