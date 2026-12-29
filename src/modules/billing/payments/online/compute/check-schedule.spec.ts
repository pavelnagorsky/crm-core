import { CheckSchedule } from './check-schedule.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const createdAt = new Date('2026-12-29T10:00:00Z');
const at = (ms: number) => new Date(createdAt.getTime() + ms);
const operation = { createdAt, expiresAt: at(3 * HOUR) };
const END = 27 * HOUR;

describe('CheckSchedule', () => {
  it.each([
    ['at once: in two minutes', 0, 2 * MINUTE],
    ['the older, the rarer', 40 * MINUTE, 50 * MINUTE],
    ['never rarer than once an hour', 10 * HOUR, 11 * HOUR],
    ['the last one on the last moment', END - MINUTE, END],
  ])('%s', (_, now, next) => {
    expect(CheckSchedule.next(operation, at(now))).toEqual(at(next));
  });

  it('is over a day after the page has closed', () => {
    expect(CheckSchedule.isOver(operation, at(END - 1))).toBe(false);
    expect(CheckSchedule.isOver(operation, at(END))).toBe(true);
    expect(CheckSchedule.next(operation, at(END))).toBeNull();
  });
});
