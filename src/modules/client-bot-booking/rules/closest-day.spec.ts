import { describe, expect, it, vi } from 'vitest';
import { FreeTimeWish } from '../interfaces/free-time-wish.interface.js';
import { closestDay } from './closest-day.js';

const TODAY = '2026-12-30';
const CLOCK = {
  timezone: 'Europe/Minsk',
  now: new Date('2026-12-30T09:00:00Z'),
};
const day = {
  date: '2027-01-02',
  times: [],
  hasMore: false,
  others: { earlier: null, next: [], later: null },
};

describe('closestDay', () => {
  const triedBy = async (wish: FreeTimeWish) => {
    const search = vi.fn().mockResolvedValue(null);
    await expect(closestDay(wish, CLOCK, search)).resolves.toBeNull();
    return search.mock.calls.map(([tried]) => tried as FreeTimeWish);
  };

  it('answers the wish itself without a word', async () => {
    await expect(closestDay({}, CLOCK, async () => day)).resolves.toEqual({
      day,
      wish: {},
      instead: null,
    });
  });

  it('looks for the same hours, then for any, then from today', async () => {
    const wish = { from: '2027-01-02', only: true, after: 1020 };
    await expect(triedBy(wish)).resolves.toEqual([
      wish,
      { from: '2027-01-02', only: false, after: 1020 },
      { from: '2027-01-02', near: 1020 },
      { near: 1020 },
    ]);
  });

  it('searches the window once when nothing narrows the wish', async () => {
    await expect(triedBy({})).resolves.toHaveLength(1);
    await expect(triedBy({ from: TODAY })).resolves.toHaveLength(1);
  });

  it('says why the day is another one', async () => {
    const second = () =>
      vi.fn().mockResolvedValueOnce(null).mockResolvedValue(day);
    await expect(
      closestDay({ from: day.date, only: true, near: 960 }, CLOCK, second()),
    ).resolves.toMatchObject({ instead: 'На это время записи нет' });
    await expect(
      closestDay({ from: '2027-01-02' }, CLOCK, second()),
    ).resolves.toMatchObject({ instead: 'Дальше свободного времени нет' });
    const last = vi.fn(async ({ from }: FreeTimeWish) =>
      from ? null : { ...day, date: TODAY },
    );
    await expect(
      closestDay({ from: '2027-01-02', only: true }, CLOCK, last),
    ).resolves.toMatchObject({ instead: 'На 2 января 2027 записи нет' });
  });

  it('names the asked day above the times of another one', async () => {
    const instead = async (wish: FreeTimeWish) =>
      (
        await closestDay(
          { from: '2026-12-31', only: true, ...wish },
          CLOCK,
          vi.fn().mockResolvedValueOnce(null).mockResolvedValue(day),
        )
      )?.instead;
    await expect(instead({})).resolves.toBe('На 31 декабря записи нет');
    await expect(instead({ after: 960 })).resolves.toBe(
      'На это время 31 декабря записи нет',
    );
  });
});
