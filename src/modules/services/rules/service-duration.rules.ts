import { DurationMode } from '@prisma/client';
import {
  LINE_MAX_MINUTES,
  LINE_MINUTES_STEP,
} from '../constants/line-duration.constants.js';
import { ServiceDuration } from '../interfaces/service-duration.interface.js';

export const SERVICE_DURATION_STEPS = [15, 30, 60] as const;

/**
 * The length fields of a service (docs/resources-rental-tech.md, section 2). FIXED has no grid.
 * RANGE has min, max and step; min is a multiple of 5, max is up to 24 hours, the step is 15, 30 or
 * 60, and the default length lies on the grid.
 */
export function isServiceDurationValid(duration: ServiceDuration): boolean {
  const { durationMinutes: value } = duration;
  const min = duration.durationMinMinutes;
  const max = duration.durationMaxMinutes;
  const step = duration.durationStepMinutes;
  if (duration.durationMode === DurationMode.FIXED)
    return min === null && max === null && step === null;
  if (min === null || max === null || step === null) return false;
  return (
    min > 0 &&
    min % LINE_MINUTES_STEP === 0 &&
    max <= LINE_MAX_MINUTES &&
    (SERVICE_DURATION_STEPS as readonly number[]).includes(step) &&
    min <= value &&
    value <= max &&
    (value - min) % step === 0 &&
    (max - min) % step === 0
  );
}
