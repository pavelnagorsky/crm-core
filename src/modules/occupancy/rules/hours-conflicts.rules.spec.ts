import { newlyOutsideLines } from './hours-conflicts.rules.js';

const line = (bookingId: string, staffId: string, startMinute: number, endMinute: number) => ({
  bookingId,
  staffId,
  date: '2026-12-31',
  startMinute,
  endMinute,
});
const work = (staffId: string, startMinute: number, endMinute: number) => ({
  staffId,
  date: '2026-12-31',
  startMinute,
  endMinute,
});

describe('visits new hours leave outside the working time', () => {
  it('finds a game cut by an earlier close, not one that still fits', () => {
    const late = line('late', 'table', 1320, 1440);
    const early = line('early', 'table', 720, 840);
    expect(
      newlyOutsideLines([early, late], [work('table', 720, 1440)], [work('table', 720, 1380)]),
    ).toEqual([late]);
  });

  it('finds every line of a closed day, people and resources', () => {
    const lines = [line('cut', 'anna', 600, 660), line('game', 'table', 900, 960)];
    expect(
      newlyOutsideLines(lines, [work('anna', 540, 1080), work('table', 720, 1440)], []),
    ).toEqual(lines);
  });

  it('skips a visit that was already outside the working time', () => {
    const own = line('own', 'anna', 1200, 1260);
    expect(newlyOutsideLines([own], [work('anna', 540, 1080)], [])).toEqual([]);
  });
});
