import { PlatformFeature } from '@prisma/client';
import { AnalyticsChange } from './analytics-change.interface.js';

export interface AnalyticsFeature extends AnalyticsChange {
  feature: PlatformFeature;
  /** Of the working businesses, a whole percent; null: the base is too small. */
  share: number | null;
}
