import {
  hasNoShiftsThisWeek,
  scheduleEndsOn,
  shiftsRemovedFromDay,
  weekStartDay,
} from './staff-schedule-ending.rules.js';

describe('staff list schedule flags', () => {
  // 2026-12-09 is a Wednesday.
  const today = '2026-12-09';

  it('starts the week on Monday', () => {
    expect(weekStartDay('2026-12-09')).toBe('2026-12-07');
    expect(weekStartDay('2026-12-07')).toBe('2026-12-07');
    expect(weekStartDay('2026-12-13')).toBe('2026-12-07');
  });

  it('reports no shifts when the week has none', () => {
    expect(hasNoShiftsThisWeek([], today)).toBe(true);
    expect(hasNoShiftsThisWeek(['2026-12-06', '2026-12-14'], today)).toBe(true);
    expect(hasNoShiftsThisWeek(['2026-12-07'], today)).toBe(false);
    expect(hasNoShiftsThisWeek(['2026-12-13'], today)).toBe(false);
  });

  it('reports the last shift day when it is within 7 days', () => {
    expect(scheduleEndsOn(['2026-12-10', '2026-12-14'], today)).toBe(
      '2026-12-14',
    );
    expect(scheduleEndsOn(['2026-12-16'], today)).toBe('2026-12-16');
    expect(scheduleEndsOn(['2026-12-09'], today)).toBe('2026-12-09');
  });

  it('is null when the schedule goes on, is over or empty', () => {
    expect(scheduleEndsOn(['2026-12-10', '2026-12-17'], today)).toBeNull();
    expect(scheduleEndsOn(['2026-12-08'], today)).toBeNull();
    expect(scheduleEndsOn([], today)).toBeNull();
  });

  it('removes shifts from tomorrow in the location, today stays', () => {
    expect(
      shiftsRemovedFromDay(new Date('2026-12-09T08:00:00Z'), 'Europe/Minsk'),
    ).toBe('2026-12-10');
    // 22:30 UTC is already the next day in Minsk.
    expect(
      shiftsRemovedFromDay(new Date('2026-12-09T22:30:00Z'), 'Europe/Minsk'),
    ).toBe('2026-12-11');
  });
});
