import { AnalyticsFeature } from './analytics-feature.interface.js';
import { AnalyticsSnapshot } from './analytics-snapshot.interface.js';

export interface UsageSnapshot extends AnalyticsSnapshot {
  working: number;
  features: AnalyticsFeature[];
  mostActive: { brandId: string; bookings: number }[];
}
