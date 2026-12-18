import { DurationMode } from '@prisma/client';
import { ServiceDuration } from '../interfaces/service-duration.interface.js';

/** The length grid of an hourly service for the audit line of its creation; nothing for a FIXED one. */
export function serviceHourlyPayload(
  service: ServiceDuration,
): { hourly: { min: number; max: number; step: number } } | undefined {
  if (service.durationMode !== DurationMode.RANGE) return undefined;
  return {
    hourly: {
      min: service.durationMinMinutes!,
      max: service.durationMaxMinutes!,
      step: service.durationStepMinutes!,
    },
  };
}
