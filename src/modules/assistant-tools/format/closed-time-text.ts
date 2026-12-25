import { ClosedTimeBlock } from '../interfaces/closed-time-block.interface.js';
import { calendarDayText } from '../../../shared/time/date-text.js';
import { idTail } from './id-tail.js';

/** The block spans more than one day: opened only in the cabinet. */
export function spansDays({ block, lastDay }: ClosedTimeBlock): boolean {
  return lastDay !== block.date;
}

/** «14:00-15:00 «Обед», повторяется» or «с 1 января 10:00 до 10 января 18:00 «Отпуск»». */
export function closedTimeText(
  closed: ClosedTimeBlock,
  timezone: string,
  now: Date,
): string {
  const { block, lastDay } = closed;
  const title = block.title ? ` «${block.title}»` : '';
  const repeat = block.repeating ? ', повторяется' : '';
  const time = spansDays(closed)
    ? `с ${calendarDayText(block.date, timezone, now)} ${block.startTime} до ${calendarDayText(lastDay, timezone, now)} ${block.endTime}`
    : `${block.startTime}-${block.endTime}`;
  return `${time}${title}${repeat}`;
}

/** The text with the ids unblock_time takes: «14:00-15:00 «Обед» [block_id=... date=2026-12-22]». */
export function closedTimeLine(
  closed: ClosedTimeBlock,
  day: string,
  timezone: string,
  now: Date,
): string {
  return `${closedTimeText(closed, timezone, now)} ${idTail({ block_id: closed.block.entityId, date: day })}`;
}
