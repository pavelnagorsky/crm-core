import { AnalyticsBusinessType } from './analytics-business-type.interface.js';
import { AnalyticsSlice } from './analytics-slice.interface.js';
import { AnalyticsSnapshot } from './analytics-snapshot.interface.js';

export interface ClientsSnapshot extends AnalyticsSnapshot {
  businesses: number;
  types: AnalyticsBusinessType[];
  teamSizes: AnalyticsSlice[] | null;
  locations: AnalyticsSlice[] | null;
  cities: AnalyticsSlice[] | null;
}
