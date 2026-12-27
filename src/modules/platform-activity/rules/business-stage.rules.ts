import { PlatformBusinessStage } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  QUIET_AFTER_DAYS,
  WORKING_MIN_ACTIONS,
  WORKING_MIN_ACTIVE_DAYS,
  WORKING_WINDOW_DAYS,
} from '../constants/platform-activity.constants.js';
import { ActivityDay } from '../interfaces/activity-day.interface.js';
import { StageFacts } from '../interfaces/stage-facts.interface.js';
import { StageHistory } from '../interfaces/stage-history.interface.js';

const actions = (day: ActivityDay) => day.bookings + day.sales;

/** The window ending on `today`. Later days count too: a location east of UTC is already in them. */
function isWorking(days: readonly ActivityDay[], today: string): boolean {
  const first = TimeUtils.addDaysStr(today, 1 - WORKING_WINDOW_DAYS);
  const active = days.filter((day) => day.day >= first && actions(day) > 0);
  return (
    active.length >= WORKING_MIN_ACTIVE_DAYS &&
    active.reduce((sum, day) => sum + actions(day), 0) >= WORKING_MIN_ACTIONS
  );
}

export function resolveBusinessStage(
  facts: StageFacts,
  now: Date,
): PlatformBusinessStage {
  const today = TimeUtils.dateOnlyStr(now);
  if (isWorking(facts.days, today)) return PlatformBusinessStage.WORKING;
  const silent =
    facts.lastActivityDay !== null &&
    facts.lastActivityDay < TimeUtils.addDaysStr(today, -QUIET_AFTER_DAYS);
  if (facts.everWorked || silent) return PlatformBusinessStage.QUIET;
  return facts.launched || facts.lastActivityDay !== null
    ? PlatformBusinessStage.STARTING
    : PlatformBusinessStage.NOT_LAUNCHED;
}

/** Whether any window of the history was a working one. `days` are in day order. */
export function everWorked(days: readonly ActivityDay[]): boolean {
  return days.some((day, index) =>
    isWorking(
      days.slice(Math.max(0, index + 1 - WORKING_WINDOW_DAYS), index + 1),
      day.day,
    ),
  );
}

/**
 * The stage of every day since the launch or the first activity, up to today: a business that went quiet long
 * ago must not look as if it did today. `days` are in day order.
 */
export function stageHistory(
  days: readonly ActivityDay[],
  launchDay: string | null,
  now: Date,
): StageHistory {
  const today = TimeUtils.dateOnlyStr(now);
  const starts = [launchDay, days[0]?.day ?? null].filter(
    (day) => day !== null,
  );
  const history: StageHistory = {
    stage: PlatformBusinessStage.NOT_LAUNCHED,
    sinceDay: null,
    everWorked: false,
  };
  if (starts.length === 0) return history;
  const start = starts.sort()[0];
  let from = 0;
  let to = 0;
  // A day ahead of UTC (a location east of it) is already part of today.
  const last = [today, days.at(-1)?.day ?? today].sort()[1];
  for (let day = start; day <= last; day = TimeUtils.addDaysStr(day, 1)) {
    while (to < days.length && days[to].day <= day) to++;
    const first = TimeUtils.addDaysStr(day, 1 - WORKING_WINDOW_DAYS);
    while (from < to && days[from].day < first) from++;
    const window = days.slice(from, to);
    history.everWorked ||= isWorking(window, day);
    const stage = resolveBusinessStage(
      {
        days: window,
        lastActivityDay: days[to - 1]?.day ?? null,
        launched: true,
        everWorked: history.everWorked,
      },
      TimeUtils.dateOnly(day),
    );
    if (stage !== history.stage || history.sinceDay === null) {
      history.stage = stage;
      history.sinceDay = day;
    }
  }
  return history;
}
