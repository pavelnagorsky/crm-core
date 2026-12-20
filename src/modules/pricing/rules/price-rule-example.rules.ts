import { DurationMode } from '@prisma/client';
import { ServiceDuration } from '../../services/interfaces/service-duration.interface.js';

/**
 * Length a preview example prices: the usual length of the service, or the first longer one a
 * rule with `minDurationMinutes` takes. Null when the service is never that long.
 */
export function exampleDuration(
  service: ServiceDuration,
  minDurationMinutes: number | null,
): number | null {
  const usual = service.durationMinutes;
  if (minDurationMinutes === null || usual >= minDurationMinutes) return usual;
  if (service.durationMode === DurationMode.FIXED) return null;
  const step = service.durationStepMinutes!;
  // The usual length lies on the grid, so whole steps from it stay there.
  const length = usual + Math.ceil((minDurationMinutes - usual) / step) * step;
  return length <= service.durationMaxMinutes! ? length : null;
}
