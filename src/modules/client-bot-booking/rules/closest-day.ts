import { calendarDayText } from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';

interface Clock {
  timezone: string;
  now: Date;
}

/** Nobody has named the day: «дальше» goes on from the times shown before. */
const NOTHING_LATER = 'Дальше свободного времени нет';

/**
 * The salon may be closed or full then: true for both. Times of another day are never shown without a word about the
 * asked one: «16:00» under «завтра в 16:00» is easily taken for tomorrow.
 */
export function notBookedThen(
  { from, after, before, near }: FreeTimeWish,
  shown: string,
  { timezone, now }: Clock,
): string {
  if (!from || shown === from) return 'На это время записи нет';
  const day = calendarDayText(from, timezone, now);
  return [after, before, near].some((minutes) => minutes !== undefined)
    ? `На это время ${day} записи нет`
    : `На ${day} записи нет`;
}

/**
 * The day that answers the wish, else the nearest one that comes close to it: the same hours later, any hours, any day
 * from today. `instead` says why it is not what was asked. Null: nothing is free in the whole booking window.
 */
export async function closestDay(
  wish: FreeTimeWish,
  clock: Clock,
  search: (wish: FreeTimeWish) => Promise<FreeDay | null>,
): Promise<{
  day: FreeDay;
  /** What the day answers. */
  wish: FreeTimeWish;
  instead: string | null;
} | null> {
  const { from, only, after, before } = wish;
  const near = wish.near ?? after ?? before;
  const hasHours = after !== undefined || before !== undefined;
  const today = TimeUtils.zonedDateStr(clock.now, clock.timezone);
  const notThen = (shown: string) => notBookedThen(wish, shown, clock);
  const attempts: {
    wish: FreeTimeWish;
    instead: ((shown: string) => string) | null;
  }[] = [
    { wish, instead: null },
    ...(only && hasHours
      ? [{ wish: { ...wish, only: false }, instead: notThen }]
      : []),
    ...(only || hasHours ? [{ wish: { from, near }, instead: notThen }] : []),
    ...(from && from > today
      ? [
          {
            wish: { near },
            instead: only || hasHours ? notThen : () => NOTHING_LATER,
          },
        ]
      : []),
  ];
  for (const attempt of attempts) {
    const day = await search(attempt.wish);
    if (day)
      return {
        day,
        wish: attempt.wish,
        instead: attempt.instead?.(day.date) ?? null,
      };
  }
  return null;
}
