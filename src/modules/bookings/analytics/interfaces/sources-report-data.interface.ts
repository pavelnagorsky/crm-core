import { TrafficSourceViews } from '../../../booking-traffic/interfaces/traffic-source-views.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { OnlineBookingTotals } from '../../interfaces/online-booking-totals.interface.js';
import { TrafficSourceTotals } from '../../interfaces/traffic-source-totals.interface.js';
import { Prisma } from '@prisma/client';

/** What the sources report reads for one period. */
export interface SourcesPeriodData {
  traffic: TrafficSourceTotals;
  views: TrafficSourceViews[];
  online: OnlineBookingTotals;
  /** Revenue of the location in the period: the base of the online share. */
  revenue: Prisma.Decimal;
}

export interface SourcesReportData {
  range: ResolvedRange;
  current: SourcesPeriodData;
  previous?: SourcesPeriodData;
  /** The first hour the pages counted a funnel select step; null before any. */
  funnelStepsSince: Date | null;
}
