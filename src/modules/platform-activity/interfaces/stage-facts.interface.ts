import { ActivityDay } from './activity-day.interface.js';

export interface StageFacts {
  /** Days with activity, at least all of the working window. */
  days: readonly ActivityDay[];
  /** `yyyy-MM-dd` of the last activity ever; null without any. */
  lastActivityDay: string | null;
  launched: boolean;
  everWorked: boolean;
}
