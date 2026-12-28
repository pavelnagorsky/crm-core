import { TimeUtils } from '../../../shared/time/time.utils.js';
import { FreeTimeWish } from '../../client-bot-booking/interfaces/free-time-wish.interface.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';

/** A day the model has passed that nothing can be booked on; null: it is fine. */
export function dayMistake(
  day: string | undefined,
  { today, lastDay }: Pick<SalonFacts, 'today' | 'lastDay'>,
): string | null {
  return day && (day < today || day > lastDay)
    ? `Онлайн-запись открыта с ${today} по ${lastDay}. Скажите об этом клиенту или предложите ближайший день.`
    : null;
}

export function wishOf({
  day,
  after,
  before,
  time,
}: {
  day?: string;
  after?: string;
  before?: string;
  time?: string;
}): FreeTimeWish {
  const minutes = (value?: string) =>
    value === undefined ? undefined : TimeUtils.hhmmToMinutes(value);
  return {
    ...(day && { from: day, only: true }),
    ...(after && { after: minutes(after) }),
    ...(before && { before: minutes(before) }),
    ...(time && { near: minutes(time) }),
  };
}
