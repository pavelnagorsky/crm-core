import { cohortMonthStarts, cohortMonths } from './client-cohorts.js';

const TZ = 'UTC';
const month = (m: number) => new Date(Date.UTC(2026, m - 1, 1));

describe('client cohorts', () => {
  it('lists the months ending with the one the period ends in', () => {
    const starts = cohortMonthStarts(new Date(Date.UTC(2026, 11, 10)), TZ, 5);
    expect(starts).toEqual([month(8), month(9), month(10), month(11), month(12)]);
  });

  it('counts a period ending on the first of a month in the month before', () => {
    const starts = cohortMonthStarts(new Date(Date.UTC(2026, 11, 1)), TZ, 2);
    expect(starts).toEqual([month(10), month(11)]);
  });

  const rows = [
    { month: month(8), newClients: 10, returned30: 4, returned60: 6, returned90: 7 },
    { month: month(11), newClients: 8, returned30: 2, returned60: 3, returned90: 3 },
  ];
  const now = new Date(Date.UTC(2026, 11, 15));
  const result = cohortMonths([month(8), month(9), month(11), month(12)], rows, TZ, now);

  it('gives the share once the window has passed', () => {
    expect(result[0]).toMatchObject({
      newClients: 10,
      returned30Pct: 40,
      returned60Pct: 60,
      returned90Pct: 70,
    });
  });

  it('leaves a window that is still open empty', () => {
    // November ends on Dec 1: 30 days later is Dec 31, after "now".
    expect(result[2]).toMatchObject({
      newClients: 8,
      returned30Pct: null,
      returned60Pct: null,
      returned90Pct: null,
    });
  });

  it('keeps a month without new clients with zeros and no shares', () => {
    expect(result[1]).toMatchObject({ newClients: 0, returned30Pct: null });
    expect(result[3].newClients).toBe(0);
  });
});
