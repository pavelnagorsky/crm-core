import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  ALL_TIMES,
  SHOWN_TIMES,
} from '../constants/client-bot-booking.constants.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { FreeTime } from '../interfaces/free-time.interface.js';

/** The nearest ones to a taken time. */
const NEAR_TIMES = 3;

const minuteOf = ({ time }: Pick<FreeTime, 'time'>) =>
  TimeUtils.hhmmToMinutes(time);

/** Every time within the hours of the wish. */
export function fitTimes<T extends Pick<FreeTime, 'time'>>(
  times: readonly T[],
  { after = 0, before = 24 * 60 }: FreeTimeWish,
): T[] {
  return times.filter((item) => {
    const minute = minuteOf(item);
    return minute >= after && minute < before;
  });
}

/**
 * The times of a day that answer the wish, in order, as many as one message takes. They are spread over the hours
 * asked for, so a person sees the first and the last of them at once.
 */
export function pickTimes<T extends Pick<FreeTime, 'time'>>(
  times: readonly T[],
  wish: FreeTimeWish,
): T[] {
  const { near, whole } = wish;
  const fit = fitTimes(times, wish);
  if (whole) return fit.slice(0, ALL_TIMES);
  if (near !== undefined)
    return [...fit]
      .sort(
        (a, b) => Math.abs(minuteOf(a) - near) - Math.abs(minuteOf(b) - near),
      )
      .slice(0, NEAR_TIMES)
      .sort((a, b) => minuteOf(a) - minuteOf(b));
  if (fit.length <= SHOWN_TIMES) return fit;
  const step = (fit.length - 1) / (SHOWN_TIMES - 1);
  return Array.from(
    { length: SHOWN_TIMES },
    (_, index) => fit[Math.round(index * step)],
  );
}
