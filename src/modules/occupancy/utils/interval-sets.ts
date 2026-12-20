import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';

/** Sorted, without overlaps. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals]
    .filter((interval) => interval.start < interval.end)
    .sort((left, right) => left.start - right.start);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const previous = merged.at(-1);
    if (!previous || interval.start > previous.end) {
      merged.push({ ...interval });
    } else {
      previous.end = Math.max(previous.end, interval.end);
    }
  }
  return merged;
}

export function intersectIntervals(
  left: readonly Interval[],
  right: readonly Interval[],
): Interval[] {
  const intersections: Interval[] = [];
  for (const a of left) {
    for (const b of right) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (start < end) intersections.push({ start, end });
    }
  }
  return mergeIntervals(intersections);
}

/** `from` without `taken`; both merged. */
export function subtractIntervals(
  from: readonly Interval[],
  taken: readonly Interval[],
): Interval[] {
  const rest: Interval[] = [];
  for (const whole of from) {
    let cursor = whole.start;
    for (const interval of taken) {
      if (interval.end <= cursor || interval.start >= whole.end) continue;
      if (interval.start > cursor)
        rest.push({ start: cursor, end: interval.start });
      cursor = Math.max(cursor, interval.end);
      if (cursor >= whole.end) break;
    }
    if (cursor < whole.end) rest.push({ start: cursor, end: whole.end });
  }
  return rest;
}

export function totalMinutes(intervals: readonly Interval[]): number {
  return intervals.reduce(
    (total, interval) => total + interval.end - interval.start,
    0,
  );
}
