import { OccupancyWindow } from '../interfaces/occupancy-window.interface.js';
import { sharePct } from './analytics-kpi.js';

/**
 * Occupancy of every timeline bucket: booked over capacity minutes of the days (or hours) that start in it.
 * Windows before the first bucket are dropped; a bucket without working time is 0.
 */
export function occupancyByBucket(
  starts: readonly Date[],
  windows: readonly OccupancyWindow[],
): number[] {
  const capacity = starts.map(() => 0);
  const booked = starts.map(() => 0);
  for (const window of windows) {
    const i = bucketIndex(starts, window.start);
    if (i < 0) continue;
    capacity[i] += window.metrics.capacityMinutes;
    booked[i] += window.metrics.bookedMinutes;
  }
  return capacity.map((minutes, i) => sharePct(booked[i], minutes));
}

/** The last bucket that starts at or before `moment`, -1 when it is before the first one. */
function bucketIndex(starts: readonly Date[], moment: Date): number {
  let found = -1;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i].getTime() > moment.getTime()) break;
    found = i;
  }
  return found;
}
