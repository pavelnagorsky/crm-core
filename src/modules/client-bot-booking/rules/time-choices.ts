import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBotChoice } from '../../client-bot/interfaces/client-bot-choice.interface.js';
import { capitalize } from '../../client-notifications/telegram/rules/booking-card.js';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTime } from '../interfaces/free-time.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { dayLabel, timeLabel } from './screen-text.js';

type ToChoice<T> = (label: string, value: T) => ClientBotChoice;

/** A button for each time. All of a day stand close together: who does it and the price are on the card then. */
export function timeChoices(
  { times }: FreeDay,
  { whole }: FreeTimeWish,
  currency: string,
  withStaff: boolean,
  toChoice: ToChoice<FreeTime>,
): ClientBotChoice[] {
  const isShort = whole && !times.some(({ session }) => session);
  if (!isShort)
    return times.map((time) =>
      toChoice(timeLabel(time, currency, withStaff), time),
    );
  const hasOnePrice = new Set(times.map(({ price }) => price)).size === 1;
  const inRow = hasOnePrice ? 4 : 2;
  return times.map((time, index) => ({
    ...toChoice(
      hasOnePrice ? time.time : timeLabel(time, currency, false),
      time,
    ),
    row: `times${Math.floor(index / inRow)}`,
  }));
}

/** The hours of a wish without its day. */
export function hoursOf({
  after,
  before,
  near,
}: FreeTimeWish): Pick<FreeTimeWish, 'after' | 'before' | 'near'> {
  return {
    ...(after !== undefined && { after }),
    ...(before !== undefined && { before }),
    ...(near !== undefined && { near }),
  };
}

/** All of the day; when even that is more than one message takes, what comes after the last of them. */
function restOf(
  times: readonly FreeTime[],
  { whole }: FreeTimeWish,
): FreeTimeWish {
  return {
    whole: true,
    ...(whole && { after: TimeUtils.hhmmToMinutes(times.at(-1)!.time) + 1 }),
  };
}

/** Where to look next: the rest of the day, other days with the same hours, any hours. */
export function dayChoices(
  { date, times, hasMore, others: { earlier, next, later } }: FreeDay,
  wish: FreeTimeWish,
  timezone: string,
  now: Date,
  toChoice: ToChoice<FreeTimeWish>,
): ClientBotChoice[] {
  const hours = hoursOf(wish);
  const on = (from: string) => ({ from, only: true, ...hours });
  const label = (day: string) => dayLabel(day, timezone, now);
  const around = [
    earlier === null
      ? null
      : toChoice(`Раньше: ${label(earlier)}`, on(earlier)),
    later === null ? null : toChoice(`Позже: ${label(later)}`, on(later)),
  ].filter((choice) => choice !== null);
  return [
    ...(hasMore
      ? [toChoice('Ещё время', { ...on(date), ...restOf(times, wish) })]
      : []),
    ...next.map((day) => ({
      ...toChoice(capitalize(label(day)), on(day)),
      row: 'next',
    })),
    ...around.map((choice) => ({ ...choice, row: 'around' })),
    ...(Object.keys(hours).length
      ? [toChoice('Любое время', { from: date, only: true })]
      : []),
  ];
}
