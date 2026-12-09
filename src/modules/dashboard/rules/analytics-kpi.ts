import { AnalyticsSeriesPoint } from '../interfaces/analytics-series-point.interface.js';

/** Relative change in percent, one decimal. Null when there is nothing to compare with. */
export function deltaPct(value: number, previous: number): number | null {
  if (previous === 0) return null;
  return +(((value - previous) / previous) * 100).toFixed(1);
}

/** Ratio in percent, one decimal. Zero when the base is empty. */
export function sharePct(part: number, whole: number): number {
  return whole > 0 ? +((part / whole) * 100).toFixed(1) : 0;
}

/** Windows of a timeline: each bucket runs to the start of the next one, the last to `end`. */
export function seriesPoints(
  starts: readonly Date[],
  end: Date,
  values: readonly number[],
): AnalyticsSeriesPoint[] {
  return starts.map((from, index) => ({
    from,
    to: starts[index + 1] ?? end,
    value: values[index] ?? 0,
  }));
}

/** Sums rows into the timeline buckets; a row that matches no bucket is dropped. */
export function sumByBucket<Row extends { bucket: Date }>(
  starts: readonly Date[],
  rows: readonly Row[],
  pick: (row: Row) => number,
): number[] {
  const index = new Map(starts.map((start, i) => [start.getTime(), i]));
  const sums = starts.map(() => 0);
  for (const row of rows) {
    const i = index.get(row.bucket.getTime());
    if (i !== undefined) sums[i] += pick(row);
  }
  return sums;
}

/** Per-bucket ratio in percent: zero where the base is empty. */
export function ratioByBucket(
  parts: readonly number[],
  wholes: readonly number[],
): number[] {
  return wholes.map((whole, i) => sharePct(parts[i] ?? 0, whole));
}
