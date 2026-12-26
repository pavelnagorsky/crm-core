import { WorkSchedule } from '../interfaces/work-schedule.interface.js';
import { SCHEDULE } from '../testing/fixtures.js';
import { closingTime, openingTime, workingDeadline } from './working-time.js';

const at = (iso: string) => new Date(iso);

/** Every day of the week. */
const daily = (
  openMinute: number,
  closeMinute: number,
  timezone = 'Europe/Minsk',
): WorkSchedule => ({
  hours: {
    week: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday,
      openMinute,
      closeMinute,
    })),
    overrides: [],
  },
  timezone,
});

describe('workingDeadline', () => {
  it('counts minutes while the location works', () => {
    // Wednesday 12:00 -> 13:00 in Minsk.
    expect(workingDeadline(SCHEDULE, at('2026-12-30T09:00:00Z'), 60)).toEqual(
      at('2026-12-30T10:00:00Z'),
    );
  });

  it('goes on the next morning with what is left', () => {
    // Wednesday 19:50: 10 minutes today, 50 tomorrow after 10:00.
    expect(workingDeadline(SCHEDULE, at('2026-12-30T16:50:00Z'), 60)).toEqual(
      at('2026-12-31T07:50:00Z'),
    );
  });

  it('starts from the opening when asked at night', () => {
    expect(workingDeadline(SCHEDULE, at('2026-12-30T22:00:00Z'), 15)).toEqual(
      at('2026-12-31T07:15:00Z'),
    );
  });

  it('skips a day off', () => {
    // Saturday 15:30: 30 minutes, then Monday 10:00.
    expect(workingDeadline(SCHEDULE, at('2027-01-02T12:30:00Z'), 60)).toEqual(
      at('2027-01-04T07:30:00Z'),
    );
  });

  it('skips special closed days', () => {
    const schedule: WorkSchedule = {
      ...SCHEDULE,
      hours: {
        ...SCHEDULE.hours,
        overrides: [
          {
            dateFrom: '2026-12-31',
            dateTo: '2027-01-03',
            days: [],
            createdAt: at('2026-12-01T00:00:00Z'),
          } as never,
        ],
      },
    };
    expect(workingDeadline(schedule, at('2026-12-30T17:30:00Z'), 15)).toEqual(
      at('2027-01-04T07:15:00Z'),
    );
  });

  it('goes over midnight without a break when the location works round the clock', () => {
    // 23:30 in Minsk.
    expect(
      workingDeadline(daily(0, 1440), at('2026-12-30T20:30:00Z'), 60),
    ).toEqual(at('2026-12-30T21:30:00Z'));
  });

  it('works by the clock without hours', () => {
    const schedule = {
      hours: { week: [], overrides: [] },
      timezone: 'Europe/Minsk',
    };
    expect(workingDeadline(schedule, at('2026-12-30T02:00:00Z'), 60)).toEqual(
      at('2026-12-30T03:00:00Z'),
    );
  });

  it('counts real minutes over a change of the clock', () => {
    // Warsaw, 28 March 2027: 02:00 becomes 03:00. 01:30 local + 60 minutes is 03:30 local.
    expect(
      workingDeadline(
        daily(0, 1440, 'Europe/Warsaw'),
        at('2027-03-28T00:30:00Z'),
        60,
      ),
    ).toEqual(at('2027-03-28T01:30:00Z'));
    // The night the salon opens an hour earlier by UTC.
    expect(
      workingDeadline(
        daily(600, 1200, 'Europe/Warsaw'),
        at('2027-03-27T18:55:00Z'),
        15,
      ),
    ).toEqual(at('2027-03-28T08:10:00Z'));
  });

  it('null for a location that does not open again', () => {
    const schedule: WorkSchedule = {
      ...SCHEDULE,
      hours: {
        ...SCHEDULE.hours,
        overrides: [
          {
            dateFrom: '2026-12-01',
            dateTo: null,
            days: [],
            createdAt: at('2026-12-01T00:00:00Z'),
          } as never,
        ],
      },
    };
    expect(
      workingDeadline(schedule, at('2026-12-30T09:00:00Z'), 15),
    ).toBeNull();
  });
});

describe('closingTime and openingTime', () => {
  it('one of the two is known', () => {
    const open = at('2026-12-30T09:00:00Z');
    expect(closingTime(SCHEDULE, open)).toEqual(at('2026-12-30T17:00:00Z'));
    expect(openingTime(SCHEDULE, open)).toBeNull();
    const night = at('2026-12-30T18:00:00Z');
    expect(closingTime(SCHEDULE, night)).toBeNull();
    expect(openingTime(SCHEDULE, night)).toEqual(at('2026-12-31T07:00:00Z'));
  });

  it('the moment of closing is closed, the moment of opening is open', () => {
    expect(closingTime(SCHEDULE, at('2026-12-30T17:00:00Z'))).toBeNull();
    expect(openingTime(SCHEDULE, at('2026-12-31T07:00:00Z'))).toBeNull();
  });
});
