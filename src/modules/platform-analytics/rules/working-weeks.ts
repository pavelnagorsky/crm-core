import { TimeUtils } from '../../../shared/time/time.utils.js';
import { mondayOf } from '../../platform-activity/rules/activity-days.rules.js';
import { AnalyticsWeek } from '../interfaces/analytics-week.interface.js';

/** Mondays of the `weeks` last weeks and of one more before them, which the first is compared with. */
export function weekStarts(today: string, weeks: number): string[] {
  const present = mondayOf(today);
  return Array.from({ length: weeks + 1 }, (_, index) =>
    TimeUtils.addDaysStr(present, 7 * (index - weeks)),
  );
}

/**
 * Who worked at the end of each week, who came since the week before and who stopped: a deleted business stops too, so
 * every week is the week before plus those who came minus those who stopped. `working` has an entry for every start.
 */
export function workingWeeks(
  starts: readonly string[],
  working: readonly (readonly string[])[],
): AnalyticsWeek[] {
  return starts.slice(1).map((weekStart, index) => {
    const before = new Set(working[index]);
    const now = new Set(working[index + 1]);
    return {
      weekStart,
      working: [...now],
      started: [...now].filter((id) => !before.has(id)),
      stopped: [...before].filter((id) => !now.has(id)),
    };
  });
}
