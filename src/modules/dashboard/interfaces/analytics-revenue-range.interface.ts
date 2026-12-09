import { SeriesGranularity } from '../enums/series-granularity.enum.js';

/** One location and a half-open period, grouped in its local timezone. */
export interface AnalyticsRevenueRange {
  locationId: string;
  from: Date;
  to: Date;
  granularity: SeriesGranularity;
  timezone: string;
}
