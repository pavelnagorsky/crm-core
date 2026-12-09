import { Prisma } from '@prisma/client';
import { AggregateSnapshot } from '../../interfaces/aggregate-snapshot.interface.js';
import { BookingCancellationTotals } from '../../interfaces/booking-cancellation-totals.interface.js';
import { BookingChannelRow } from '../../interfaces/booking-channel-row.interface.js';
import { BookingLeadTimeRow } from '../../interfaces/booking-lead-time-row.interface.js';
import { NoShowClientRow } from '../../interfaces/no-show-client-row.interface.js';
import { SeriesRow } from '../../interfaces/series-row.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';

/** The bookings of one period: counts by status, the same by bucket, and the money lost. */
export interface BookingsPeriodData {
  snapshot: AggregateSnapshot;
  series: SeriesRow[];
  lostRevenue: Prisma.Decimal;
}

export interface BookingsReportData {
  range: ResolvedRange;
  current: BookingsPeriodData;
  /** Absent when the request turned the comparison off. */
  previous?: BookingsPeriodData;
  channels: BookingChannelRow[];
  leadTimes: BookingLeadTimeRow[];
  cancellations: BookingCancellationTotals;
  noShowClients: NoShowClientRow[];
}
