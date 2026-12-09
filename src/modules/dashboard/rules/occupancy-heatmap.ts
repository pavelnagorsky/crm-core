import { OccupancyMetrics } from '../../occupancy/interfaces/occupancy-metrics.interface.js';

export interface HeatmapCell {
  hour: number;
  /** Null when nobody works at that hour. */
  pct: number | null;
}

export interface HeatmapRow {
  /** ISO weekday: 1 is Monday, 7 is Sunday. */
  weekday: number;
  /** Nobody works on this weekday in the period. */
  closed: boolean;
  cells: HeatmapCell[];
}

export interface Heatmap {
  hours: number[];
  rows: HeatmapRow[];
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * Occupancy by weekday and hour. Only the hours somebody works at on some weekday are shown,
 * so a salon that opens at 10:00 gets no empty morning columns.
 */
export function occupancyHeatmap(
  byHourOfWeek: Record<string, OccupancyMetrics>,
): Heatmap {
  const cell = (weekday: number, hour: number) =>
    byHourOfWeek[`${weekday}-${hour}`];
  const hours = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) =>
    WEEKDAYS.some((weekday) => (cell(weekday, hour)?.capacityMinutes ?? 0) > 0),
  );
  const rows = WEEKDAYS.map((weekday) => {
    const cells = hours.map((hour): HeatmapCell => {
      const metrics = cell(weekday, hour);
      const capacity = metrics?.capacityMinutes ?? 0;
      return {
        hour,
        pct:
          capacity > 0 ? Math.round((metrics.bookedMinutes / capacity) * 100) : null,
      };
    });
    return { weekday, closed: cells.every((c) => c.pct === null), cells };
  });
  return { hours, rows };
}
