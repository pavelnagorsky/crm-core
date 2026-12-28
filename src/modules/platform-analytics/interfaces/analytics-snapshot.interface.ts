import { AnalyticsLists } from './analytics-lists.type.js';
import { AnalyticsRange } from './analytics-range.interface.js';

/**
 * A tab counted at one moment. The numbers of businesses are the lengths of its lists, so a number and the list it opens
 * cannot differ while the snapshot is cached.
 */
export interface AnalyticsSnapshot {
  computedAt: Date;
  range: AnalyticsRange;
  lists: AnalyticsLists;
}
