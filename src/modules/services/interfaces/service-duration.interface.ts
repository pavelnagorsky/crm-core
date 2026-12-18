import { DurationMode } from '@prisma/client';

/** How long a line of the service may last (docs/resources-rental-tech.md, 5.1). */
export interface ServiceDuration {
  durationMode: DurationMode;
  /** FIXED - the visit length; RANGE - the default length. */
  durationMinutes: number;
  durationMinMinutes: number | null;
  durationMaxMinutes: number | null;
  durationStepMinutes: number | null;
}
