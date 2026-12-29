import { describe, expect, it } from 'vitest';
import { FreeDay } from '../interfaces/free-day.interface.js';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { NOW } from '../testing/fixtures.js';
import { dayChoices, timeChoices } from './time-choices.js';

const time = (at: string, price = '45.00') => ({
  time: at,
  price,
  staffIds: ['olga'],
  staffNames: ['Ольга'],
  session: null,
});
const day = (over: Partial<FreeDay> = {}): FreeDay => ({
  date: '2027-01-02',
  times: ['10:00', '10:30', '11:00', '11:30', '12:00'].map((at) => time(at)),
  hasMore: true,
  others: {
    earlier: '2026-12-31',
    next: ['2027-01-03', '2027-01-04', '2027-01-05'],
    later: '2027-01-09',
  },
  ...over,
});
const days = (wish: FreeTimeWish, over: Partial<FreeDay> = {}) =>
  dayChoices(day(over), wish, 'Europe/Minsk', NOW, (label, value) => ({
    label,
    value: { ...value },
  }));
const times = (wish: FreeTimeWish, of = day()) =>
  timeChoices(of, wish, 'BYN', true, (label) => ({ label, value: {} }));

describe('dayChoices', () => {
  it('keeps the hours on every other day', () => {
    const wish = { from: '2027-01-02', after: 1020 };
    expect(days(wish).map(({ label, row }) => [label, row])).toEqual([
      ['Ещё время', undefined],
      ['Вс 3 янв', 'next'],
      ['Пн 4 янв', 'next'],
      ['Вт 5 янв', 'next'],
      ['Раньше: завтра', 'around'],
      ['Позже: сб 9 янв', 'around'],
      ['Любое время', undefined],
    ]);
    expect(days(wish)[0].value).toEqual({
      from: '2027-01-02',
      only: true,
      after: 1020,
      whole: true,
    });
    expect(days(wish)[1].value).toMatchObject({
      from: '2027-01-03',
      after: 1020,
    });
    expect(days(wish).at(-1)!.value).toEqual({
      from: '2027-01-02',
      only: true,
    });
  });

  it('offers no more times when all are shown', () => {
    const none = { earlier: null, next: [], later: null };
    expect(days({}, { hasMore: false, others: none })).toEqual([]);
    expect(days({ whole: true }, { hasMore: false, others: none })).toEqual([]);
  });

  it('looks for the taken time on other days, or for any', () => {
    const shown = days({ from: '2027-01-02', only: true, near: 1020 });
    expect(shown[1].value).toEqual({
      from: '2027-01-03',
      only: true,
      near: 1020,
    });
    expect(shown.at(-1)).toEqual({
      label: 'Любое время',
      value: { from: '2027-01-02', only: true },
    });
  });

  it('goes on after the last time when a day does not fit one message', () =>
    expect(days({ whole: true })[0]).toMatchObject({
      label: 'Ещё время',
      value: { whole: true, after: 12 * 60 + 1 },
    }));
});

describe('timeChoices', () => {
  it('puts all times of a day close together', () => {
    const all = times({ whole: true });
    expect(all.map(({ label }) => label)).toContain('10:30');
    expect(all.map(({ row }) => row)).toEqual([
      'times0',
      'times0',
      'times0',
      'times0',
      'times1',
    ]);
  });

  it('keeps prices that differ', () => {
    const [first] = times(
      { whole: true },
      day({ times: [time('10:00'), time('11:00', '60.00')] }),
    );
    expect(first.label.replaceAll('\u00a0', ' ')).toBe('10:00 · 45 BYN');
  });

  it('names the master while there are few', () =>
    expect(times({})[0]).toMatchObject({
      label: expect.stringContaining('Ольга'),
    }));
});
