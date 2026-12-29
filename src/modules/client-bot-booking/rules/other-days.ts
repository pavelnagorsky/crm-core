import { TimeUtils } from '../../../shared/time/time.utils.js';
import { NEXT_DAYS } from '../constants/client-bot-booking.constants.js';
import { OtherDays } from '../interfaces/other-days.interface.js';

const WEEK = 7;

/** `free`: days with the hours that were asked for, in order. */
export function otherDays(free: readonly string[], shown: string): OtherDays {
  const after = free.filter((day) => day > shown);
  const next = after.slice(0, NEXT_DAYS);
  const inWeek = TimeUtils.addDaysStr(shown, WEEK);
  return {
    earlier: free.findLast((day) => day < shown) ?? null,
    next,
    later: after.slice(NEXT_DAYS).find((day) => day >= inWeek) ?? null,
  };
}
