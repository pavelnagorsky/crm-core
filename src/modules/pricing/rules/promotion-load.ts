import { OccupancyMetrics } from '../../occupancy/interfaces/occupancy-metrics.interface.js';

export interface PromotionWindow {
  /** ISO weekdays 1-7. */
  weekdays: number[];
  /** Hours of the day any interval touches. */
  hours: number[];
  fromMinute: number;
  toMinute: number;
}

interface WindowInput {
  weekdaysMask: number;
  intervals: readonly { startMinute: number; endMinute: number }[];
}

const MINUTES_IN_HOUR = 60;

/**
 * The weekdays and hours a promotion works in. A mask of 0 is every day. Null without intervals:
 * the promotion works the whole day and its load is not told from the salon's.
 */
export function promotionWindow(rule: WindowInput): PromotionWindow | null {
  if (rule.intervals.length === 0) return null;
  const weekdays = [1, 2, 3, 4, 5, 6, 7].filter(
    (day) =>
      rule.weekdaysMask === 0 || (rule.weekdaysMask & (1 << (day - 1))) !== 0,
  );
  const hours = new Set<number>();
  for (const interval of rule.intervals) {
    const last = Math.ceil(interval.endMinute / MINUTES_IN_HOUR);
    for (
      let hour = Math.floor(interval.startMinute / MINUTES_IN_HOUR);
      hour < last;
      hour += 1
    )
      hours.add(hour);
  }
  return {
    weekdays,
    hours: [...hours].sort((a, b) => a - b),
    fromMinute: Math.min(
      ...rule.intervals.map((interval) => interval.startMinute),
    ),
    toMinute: Math.max(...rule.intervals.map((interval) => interval.endMinute)),
  };
}

/** Booked share of the working time in the window, percent with one decimal; null without working time. */
export function windowOccupancy(
  byHourOfWeek: Readonly<Record<string, OccupancyMetrics>>,
  window: PromotionWindow,
): number | null {
  let capacity = 0;
  let booked = 0;
  for (const weekday of window.weekdays)
    for (const hour of window.hours) {
      const cell = byHourOfWeek[`${weekday}-${hour}`];
      capacity += cell?.capacityMinutes ?? 0;
      booked += cell?.bookedMinutes ?? 0;
    }
  return capacity > 0 ? +((booked / capacity) * 100).toFixed(1) : null;
}
