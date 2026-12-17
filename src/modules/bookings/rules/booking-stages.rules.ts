import { BookingExecutionMode } from '@prisma/client';

/**
 * The old mode column, still written until stage 2 of docs/companies-groups-tech.md removes it:
 * PARALLEL when every line of several is in stage 0. Nothing in the code reads it.
 */
export function storedExecutionMode(
  stages: readonly number[],
): BookingExecutionMode {
  return stages.length > 1 && stages.every((stage) => stage === 0)
    ? BookingExecutionMode.PARALLEL
    : BookingExecutionMode.SEQUENTIAL;
}
