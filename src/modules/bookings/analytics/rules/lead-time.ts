import { LeadTimeBucket } from '../../enums/lead-time-bucket.enum.js';
import { BookingLeadTimeRow } from '../../interfaces/booking-lead-time-row.interface.js';
import {
  LEAD_TIME_BUCKETS,
  leadTimeBucket,
} from '../../rules/booking-report.rules.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';

export interface LeadTimeTotals {
  avgDays: number;
  buckets: {
    bucket: LeadTimeBucket;
    count: number;
    sharePct: number;
    cancelPct: number;
  }[];
}

/** How far ahead visits are booked: the average and the four buckets from the grouped rows. */
export function leadTimeTotals(rows: readonly BookingLeadTimeRow[]): LeadTimeTotals {
  const count = new Map<LeadTimeBucket, number>();
  const cancelled = new Map<LeadTimeBucket, number>();
  let total = 0;
  let totalDays = 0;
  for (const row of rows) {
    const bucket = leadTimeBucket(row.days);
    count.set(bucket, (count.get(bucket) ?? 0) + row.count);
    cancelled.set(bucket, (cancelled.get(bucket) ?? 0) + row.cancelled);
    total += row.count;
    totalDays += row.totalDays;
  }
  return {
    avgDays: total > 0 ? +(totalDays / total).toFixed(1) : 0,
    buckets: LEAD_TIME_BUCKETS.map((bucket) => ({
      bucket,
      count: count.get(bucket) ?? 0,
      sharePct: sharePct(count.get(bucket) ?? 0, total),
      cancelPct: sharePct(cancelled.get(bucket) ?? 0, count.get(bucket) ?? 0),
    })),
  };
}
