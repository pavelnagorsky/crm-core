import { HttpStatus } from '@nestjs/common';
import { DurationMode } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ServiceDuration } from '../../services/interfaces/service-duration.interface.js';

const CABINET_STEP = 5;
const MAX_LINE_MINUTES = 1440;
const MINUTE_MS = 60_000;

/** Who asks for the length: the cabinet sets any multiple of 5, a guest picks from the service grid. */
export type LineDurationChannel = 'cabinet' | 'online';

function invalid(): never {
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
    if (requested !== service.durationMinutes) invalid();
    return requested;
  }
  if (!Number.isInteger(requested)) invalid();
  if (channel === 'cabinet') return cabinetDuration(requested);
  const min = service.durationMinMinutes!;
  const max = service.durationMaxMinutes!;
  const step = service.durationStepMinutes!;
  if (requested < min || requested > max || (requested - min) % step !== 0)
    invalid();
  return requested;
}

/**
 * A length the cabinet sets for an hourly line, a custom time one included: a multiple of 5 up to 24 hours.
 */
export function cabinetDuration(minutes: number): number {
  if (
    !Number.isInteger(minutes) ||
    minutes < CABINET_STEP ||
    minutes > MAX_LINE_MINUTES ||
    minutes % CABINET_STEP !== 0
  )
    invalid();
  return minutes;
}

/**
 * The interval a line takes (docs/resources-rental-tech.md, 5.1): the service, then the buffer cut by the end of the
 * shift. Only the service has to fit in the shift; a game 22:00-24:00 with a 10 minute cleanup ends at 24:00.
 * `shiftEndMs` null - no shift bound (a custom time line), the buffer stays whole.
 */
export function lineInterval(
  startMs: number,
  serviceMinutes: number,
  bufferMinutes: number,
  shiftEndMs: number | null,
): { startMs: number; serviceEndMs: number; endMs: number } {
  const serviceEndMs = startMs + serviceMinutes * MINUTE_MS;
  const bufferMs = bufferMinutes * MINUTE_MS;
  const room =
    shiftEndMs === null ? bufferMs : Math.max(0, shiftEndMs - serviceEndMs);
  return {
    startMs,
    serviceEndMs,
    endMs: serviceEndMs + Math.min(bufferMs, room),
  };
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
      invalid();
    chosen.set(key, lineDuration(service, minutes, channel));
  }
  return chosen;
}

/**
 * The span the price engine reads for an hourly line (docs/resources-rental-tech.md, 5.2): the start and
 * the end of the service, without the buffer. Sent with every line that has a time; the engine reads it
 * only for RANGE services.
 */
export function lineSpan(line: { startAt: Date; serviceDuration: number }): {
  startMs: number;
  endMs: number;
} {
  const startMs = line.startAt.getTime();
  return { startMs, endMs: startMs + line.serviceDuration * MINUTE_MS };
}
