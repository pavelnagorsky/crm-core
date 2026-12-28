import { AnalyticsBucket } from '../enums/analytics-bucket.enum.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { AnalyticsRowKind as Kind } from '../enums/analytics-row-kind.enum.js';
import { AnalyticsTab as Tab } from '../enums/analytics-tab.enum.js';
import { AnalyticsMetricSource } from '../interfaces/analytics-metric-source.interface.js';

const source = (
  tab: AnalyticsMetricSource['tab'],
  kind = Kind.BUSINESSES,
  bucket = AnalyticsBucket.NONE,
): AnalyticsMetricSource => ({ tab, kind, bucket });
const { REQUIRED, OPTIONAL } = AnalyticsBucket;

/** Where the list of a number comes from and what its rows are. */
export const ANALYTICS_METRICS: Record<Metric, AnalyticsMetricSource> = {
  [Metric.REGISTRATIONS]: source(Tab.GROWTH, Kind.PEOPLE),
  [Metric.REGISTRATION_SOURCE]: source(Tab.GROWTH, Kind.PEOPLE, REQUIRED),
  [Metric.REGISTRATION_METHOD]: source(Tab.GROWTH, Kind.PEOPLE, REQUIRED),
  [Metric.JOURNEY_NO_BUSINESS]: source(Tab.GROWTH, Kind.PEOPLE),
  [Metric.JOURNEY_NOT_SET_UP]: source(Tab.GROWTH),
  [Metric.JOURNEY_NOT_WORKING]: source(Tab.GROWTH),
  [Metric.JOURNEY_NOT_PAID]: source(Tab.GROWTH),
  [Metric.NEW_BUSINESSES]: source(Tab.GROWTH),
  [Metric.WORKING]: source(Tab.GROWTH),
  [Metric.NOT_RENEWED]: source(Tab.GROWTH),
  [Metric.WEEK_WORKING]: source(Tab.GROWTH, Kind.BUSINESSES, REQUIRED),
  [Metric.WEEK_STARTED]: source(Tab.GROWTH, Kind.BUSINESSES, REQUIRED),
  [Metric.WEEK_STOPPED]: source(Tab.GROWTH, Kind.BUSINESSES, REQUIRED),
  [Metric.RECEIVED]: source(Tab.MONEY, Kind.PAYMENTS, OPTIONAL),
  [Metric.MONTHLY_INCOME]: source(Tab.MONEY),
  [Metric.EXPECTED]: source(Tab.MONEY),
  [Metric.PAYING]: source(Tab.MONEY),
  [Metric.PLAN]: source(Tab.MONEY, Kind.BUSINESSES, REQUIRED),
  [Metric.LOST]: source(Tab.MONEY),
  [Metric.BUSINESS_TYPE]: source(Tab.CLIENTS, Kind.BUSINESSES, REQUIRED),
  [Metric.TEAM_SIZE]: source(Tab.CLIENTS, Kind.BUSINESSES, REQUIRED),
  [Metric.LOCATIONS]: source(Tab.CLIENTS, Kind.BUSINESSES, REQUIRED),
  [Metric.CITY]: source(Tab.CLIENTS, Kind.BUSINESSES, REQUIRED),
  [Metric.FEATURE]: source(Tab.USAGE, Kind.BUSINESSES, REQUIRED),
};
