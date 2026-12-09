import { TimeUtils } from '../../../shared/time/time.utils.js';
import { OccupancyCalculationResult } from '../../occupancy/interfaces/occupancy-calculation-result.interface.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { OccupancyWindow } from '../interfaces/occupancy-window.interface.js';

/**
 * Occupancy windows for a chart of the given granularity: hours for an hourly chart, days for the rest
 * (a week or a month bucket collects its days).
 */
export function occupancyWindows(
  result: OccupancyCalculationResult,
  granularity: SeriesGranularity,
  timezone: string,
): OccupancyWindow[] {
  if (granularity === SeriesGranularity.HOUR) {
    return Object.entries(result.byHour).map(([key, metrics]) => {
      // "2026-12-09-14": the date, then the hour.
      const split = key.lastIndexOf('-');
      const hour = key.slice(split + 1).padStart(2, '0');
      return {
        start: TimeUtils.localToUtc(`${key.slice(0, split)}T${hour}:00:00`, timezone),
        metrics,
      };
    });
  }
  return Object.entries(result.byDay).map(([date, metrics]) => ({
    start: TimeUtils.zonedDateStart(date, timezone),
    metrics,
  }));
}
