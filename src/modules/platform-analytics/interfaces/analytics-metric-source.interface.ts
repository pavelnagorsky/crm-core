import { AnalyticsBucket } from '../enums/analytics-bucket.enum.js';
import { AnalyticsRowKind } from '../enums/analytics-row-kind.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';

export interface AnalyticsMetricSource {
  /** The services have no lists, «Где дожать» has its own address. */
  tab: Exclude<AnalyticsTab, AnalyticsTab.SERVICES | AnalyticsTab.LEADS>;
  kind: AnalyticsRowKind;
  bucket: AnalyticsBucket;
}
