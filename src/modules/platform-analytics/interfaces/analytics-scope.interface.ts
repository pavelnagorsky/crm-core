import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AnalyticsRange } from './analytics-range.interface.js';

/** Whom the analytics counts. Test businesses are in nothing but `testBrandIds`. */
export interface AnalyticsScope {
  now: Date;
  range: AnalyticsRange;
  /** Deleted ones included. */
  businesses: PlatformBusinessRow[];
  living: PlatformBusinessRow[];
  testBrandIds: string[];
}
