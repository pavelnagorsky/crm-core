import {
  creditsDaysLeft,
  smsDaysLeft,
  utcDay,
  utcDayBefore,
} from './sms-balance.rules.js';

describe('smsDaysLeft', () => {
  it('divides the messages left by the average use of 30 days', () => {
    // 40 a day: 280 last 7 days, 279 fewer.
    expect(smsDaysLeft({ sms: 280, money: null, credits: null }, 1200)).toBe(7);
    expect(smsDaysLeft({ sms: 279, money: null, credits: null }, 1200)).toBe(6);
    // 5 a day.
    expect(smsDaysLeft({ sms: 35, money: '1.00', credits: null }, 150)).toBe(7);
    expect(smsDaysLeft({ sms: 0, money: null, credits: null }, 150)).toBe(0);
  });

  it('is unknown without sends, without an answer or with money only', () => {
    expect(smsDaysLeft({ sms: 100, money: null, credits: null }, 0)).toBeNull();
    expect(smsDaysLeft(null, 100)).toBeNull();
    expect(
      smsDaysLeft({ sms: null, money: '12.50', credits: '12.50' }, 100),
    ).toBeNull();
  });
});

describe('creditsDaysLeft', () => {
  const start = new Date('2026-11-20T00:00:00Z');
  /** One snapshot a day from `start`. */
  const daily = (values: number[]) =>
    values.map((credits, i) => ({
      day: new Date(start.getTime() + i * 24 * 60 * 60 * 1000),
      credits,
    }));

  it('divides what is left by the average daily drop', () => {
    // 10 a day over 6 pairs; 40 left lasts 4 days.
    expect(creditsDaysLeft(40, daily([100, 90, 80, 70, 60, 50, 40]))).toBe(4);
    expect(creditsDaysLeft(39, daily([100, 90, 80, 70, 60, 50, 40]))).toBe(3);
    expect(creditsDaysLeft(0, daily([100, 90, 80, 70, 60, 50, 40]))).toBe(0);
  });

  it('ignores top-ups: a rise adds no drop, its day still counts', () => {
    // Drops 10 x5 = 50 over 6 pairs, the rise is skipped: 8.33 a day.
    expect(creditsDaysLeft(50, daily([100, 90, 80, 70, 60, 500, 490]))).toBe(6);
  });

  it('divides by the days between snapshots when a day is missing', () => {
    const snapshots = [
      ...daily([100, 90, 80, 70, 60, 50]),
      // A day was missed: 50 -> 30 over 2 days.
      { day: new Date('2026-11-27T00:00:00Z'), credits: 30 },
    ];
    // Drops 50 + 20 = 70 over 7 days: 10 a day.
    expect(creditsDaysLeft(30, snapshots)).toBe(3);
  });

  it('sorts snapshots by day', () => {
    expect(
      creditsDaysLeft(40, daily([100, 90, 80, 70, 60, 50, 40]).reverse()),
    ).toBe(4);
  });

  it('is unknown with fewer than 7 snapshots or without a drop', () => {
    expect(creditsDaysLeft(40, daily([100, 90, 80, 70, 60, 50]))).toBeNull();
    expect(creditsDaysLeft(40, [])).toBeNull();
    expect(creditsDaysLeft(40, daily([50, 50, 50, 50, 50, 50, 50]))).toBeNull();
    expect(creditsDaysLeft(40, daily([10, 20, 30, 40, 50, 60, 70]))).toBeNull();
  });

  it('works on 7 snapshots exactly', () => {
    expect(creditsDaysLeft(5, daily([11, 10, 9, 8, 7, 6, 5]))).toBe(5);
  });
});

describe('utc days', () => {
  it('cuts the time off and counts back whole days', () => {
    const now = new Date('2026-12-04T23:59:59Z');
    expect(utcDay(now)).toEqual(new Date('2026-12-04T00:00:00Z'));
    expect(utcDayBefore(now, 30)).toEqual(new Date('2026-11-04T00:00:00Z'));
  });
});
