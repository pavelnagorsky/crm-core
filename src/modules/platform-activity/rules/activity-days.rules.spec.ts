import { weeklyActivity } from './activity-days.rules.js';

describe('weeklyActivity', () => {
  it('sums by week from Monday and keeps empty weeks', () => {
    const counts = { bookings: 2, online: 1, sales: 3 };
    // 2026-06-30 is a Tuesday.
    expect(
      weeklyActivity(
        [
          { day: '2026-06-14', ...counts },
          { day: '2026-06-29', ...counts },
          { day: '2026-07-01', ...counts },
        ],
        '2026-06-30',
        3,
      ),
    ).toEqual([
      { weekStart: '2026-06-15', bookings: 0, online: 0, sales: 0 },
      { weekStart: '2026-06-22', bookings: 0, online: 0, sales: 0 },
      { weekStart: '2026-06-29', bookings: 4, online: 2, sales: 6 },
    ]);
  });
});
