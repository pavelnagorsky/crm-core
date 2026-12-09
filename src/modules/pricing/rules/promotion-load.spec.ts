import { describe, expect, it } from 'vitest';
import { promotionWindow, windowOccupancy } from './promotion-load.js';

describe('promotionWindow', () => {
  it('has no window without intervals', () => {
    expect(promotionWindow({ weekdaysMask: 2, intervals: [] })).toBeNull();
  });

  it('takes the weekdays of the mask and the hours the intervals touch', () => {
    const window = promotionWindow({
      weekdaysMask: 0b0000010,
      intervals: [{ startMinute: 16 * 60 + 30, endMinute: 19 * 60 }],
    });
    expect(window).toEqual({
      weekdays: [2],
      hours: [16, 17, 18],
      fromMinute: 990,
      toMinute: 1140,
    });
  });

  it('runs every day with a zero mask', () => {
    const window = promotionWindow({
      weekdaysMask: 0,
      intervals: [{ startMinute: 600, endMinute: 660 }],
    });
    expect(window?.weekdays).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('windowOccupancy', () => {
  const cell = (capacityMinutes: number, bookedMinutes: number) => ({
    capacityMinutes,
    bookedMinutes,
    pct: 0,
    closed: false,
  });
  const window = {
    weekdays: [2],
    hours: [16, 17],
    fromMinute: 960,
    toMinute: 1080,
  };

  it('sums the working and booked minutes of the window', () => {
    expect(
      windowOccupancy(
        { '2-16': cell(60, 15), '2-17': cell(60, 30), '3-16': cell(60, 60) },
        window,
      ),
    ).toBe(37.5);
  });

  it('is null without working time', () => {
    expect(windowOccupancy({}, window)).toBeNull();
  });
});
