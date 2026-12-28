import { describe, expect, it } from 'vitest';
import { FreeTime } from '../interfaces/free-time.interface.js';
import { pickTimes } from './pick-times.js';

const at = (...times: string[]): FreeTime[] =>
  times.map((time) => ({
    time,
    price: '45.00',
    staffIds: [],
    staffNames: [],
    session: null,
  }));
const day = at(
  ...Array.from(
    { length: 11 },
    (_, i) => `${String(i + 9).padStart(2, '0')}:00`,
  ),
);
const names = (times: FreeTime[]) => times.map(({ time }) => time);

describe('pickTimes', () => {
  it('spreads over the day without a wish', () => {
    expect(names(pickTimes(day, {}))).toEqual([
      '09:00',
      '11:00',
      '13:00',
      '15:00',
      '17:00',
      '19:00',
    ]);
  });

  it('keeps inside the wish', () => {
    expect(names(pickTimes(day, { after: 17 * 60 }))).toEqual([
      '17:00',
      '18:00',
      '19:00',
    ]);
    const quarters = at(
      '17:00',
      '17:15',
      '17:30',
      '17:45',
      '18:00',
      '18:15',
      '18:30',
      '18:45',
      '19:00',
      '19:15',
      '19:30',
    );
    expect(names(pickTimes(quarters, { after: 17 * 60 }))).toEqual([
      '17:00',
      '17:30',
      '18:00',
      '18:30',
      '19:00',
      '19:30',
    ]);
    expect(names(pickTimes(day, { before: 11 * 60 }))).toEqual([
      '09:00',
      '10:00',
    ]);
  });

  it('gives the nearest to a taken time in order', () => {
    expect(names(pickTimes(day, { near: 14 * 60 + 10 }))).toEqual([
      '13:00',
      '14:00',
      '15:00',
    ]);
  });

  it('has nothing to give', () => {
    expect(pickTimes(day, { after: 22 * 60 })).toEqual([]);
  });
});
