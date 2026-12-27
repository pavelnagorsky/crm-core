import { PlatformFeature } from '@prisma/client';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';

export interface FeatureSource {
  feature: PlatformFeature;
  load: (from: string, to: string) => Promise<DailyUsage[]>;
  /** The first day the source still holds in full; absent when it keeps everything. */
  retainedFrom?: (now: Date) => string;
}
