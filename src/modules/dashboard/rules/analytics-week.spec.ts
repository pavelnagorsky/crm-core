import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { usualWeek, weekDays, weekMonday } from './analytics-week.js';

const d = (value: number) => MoneyUtils.decimal(value);

/** 100 a day from `from` for `days` days. */
function earned(from: string, days: number) {
  const map = new Map<string, ReturnType<typeof d>>();
  const start = new Date(`${from}T00:00:00.000Z`);
  for (let i = 0; i < days; i += 1) {
    const day = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    map.set(day, d(100));
  }
  return map;
}

describe('weekMonday', () => {
  it.each([
    ['2026-12-14', '2026-12-14'],
    ['2026-12-17', '2026-12-14'],
    ['2026-12-20', '2026-12-14'],
  ])('%s is in the week of %s', (day, monday) => {
    expect(weekMonday(day)).toBe(monday);
  });
});

describe('usualWeek', () => {
  it('averages the four full weeks before', () => {
    expect(usualWeek('2026-12-14', earned('2026-10-01', 80), '2026-10-01')).toEqual({
      amount: d(700),
      weeks: 4,
    });
  });

  it('counts only weeks that start on or after the first day with data', () => {
    // Data from Wednesday 25 November: the weeks of 30 November and 7 December are full.
    const usual = usualWeek('2026-12-14', earned('2026-11-25', 19), '2026-11-25');
    expect(usual).toEqual({ amount: d(700), weeks: 2 });
  });

  it('has no usual week before the first full week or without data', () => {
    expect(usualWeek('2026-12-14', earned('2026-12-09', 5), '2026-12-09')).toBeNull();
    expect(usualWeek('2026-12-14', new Map(), null)).toBeNull();
  });
});

describe('weekDays', () => {
  it('shows earned up to today and booked from today on', () => {
    const days = weekDays(
      '2026-12-14',
      '2026-12-17',
      new Map([
        ['2026-12-14', d(100)],
        ['2026-12-17', d(40)],
      ]),
      new Map([
        ['2026-12-16', d(999)],
        ['2026-12-17', d(60)],
        ['2026-12-19', d(200)],
      ]),
    );
    expect(days.map((day) => [day.date, day.earned.toNumber(), day.booked.toNumber()])).toEqual([
      ['2026-12-14', 100, 0],
      ['2026-12-15', 0, 0],
      ['2026-12-16', 0, 0],
      ['2026-12-17', 40, 60],
      ['2026-12-18', 0, 0],
      ['2026-12-19', 0, 200],
      ['2026-12-20', 0, 0],
    ]);
  });
});
