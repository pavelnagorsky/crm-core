import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  CalendarEventRepeatType,
  CalendarEventType,
  StaffKind,
} from '@prisma/client';
import { CalendarEventWithCancellations } from '../interfaces/calendar-types.interface.js';
import { CalendarCalculator } from './calendar.calculator.js';

const compute = new CalendarCalculator();
function block(
  overrides: Partial<CalendarEventWithCancellations> = {},
): CalendarEventWithCancellations {
  return {
    id: 'block',
    locationId: 'location',
    staffId: null,
    type: CalendarEventType.BLOCK,
    reason: null,
    title: null,
    notes: null,
    repeatType: CalendarEventRepeatType.NONE,
    startDateTime: new Date('2026-10-16T23:00:00Z'),
    endDateTime: new Date('2026-10-17T02:00:00Z'),
    daysMask: null,
    repeatUntil: null,
    createdByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    cancelledOccurrences: [],
    ...overrides,
  };
}
describe('Calendar blocking intervals', () => {
  it('includes the previous day when a one-time block runs past midnight', () => {
    const index = compute.expandBlockEvents(
      [block()],
      ['2026-10-17'],
      ['staff'],
      'UTC',
    );
    expect(index.get('staff')?.get('2026-10-17')).toMatchObject([
      { start: 0, end: 120 },
    ]);
  });
  it('blocks all of the requested day inside a multi-day event', () => {
    const index = compute.expandBlockEvents(
      [block({ endDateTime: new Date('2026-10-19T02:00:00Z') })],
      ['2026-10-18'],
      ['staff'],
      'UTC',
    );
    expect(index.get('staff')?.get('2026-10-18')).toMatchObject([
      { start: 0, end: 1440 },
    ]);
  });
  it('includes an overnight weekly occurrence that started on the previous weekday', () => {
    const index = compute.expandBlockEvents(
      [
        block({
          repeatType: CalendarEventRepeatType.WEEKLY,
          daysMask: '0000100',
        }),
      ],
      ['2026-10-24'],
      ['staff'],
      'UTC',
    );
    expect(index.get('staff')?.get('2026-10-24')).toMatchObject([
      { start: 0, end: 120 },
    ]);
  });
  it('respects a cancelled overnight occurrence', () => {
    const index = compute.expandBlockEvents(
      [
        block({
          repeatType: CalendarEventRepeatType.WEEKLY,
          daysMask: '0000100',
          cancelledOccurrences: [{ occurrenceDate: new Date('2026-10-23') }],
        }),
      ],
      ['2026-10-24'],
      ['staff'],
      'UTC',
    );
    expect(index.size).toBe(0);
  });
  it('splits a block on local dates in a timezone ahead of UTC', () => {
    const index = compute.expandBlockEvents(
      [block()],
      ['2026-10-17'],
      ['staff'],
      'Europe/Moscow',
    );
    expect(index.get('staff')?.get('2026-10-17')).toMatchObject([
      { start: 120, end: 300 },
    ]);
  });
});

describe('Calendar closed time', () => {
  const shift = (staffId: string, date: string, from: string, to: string) => ({
    staffId,
    date,
    startMinute: TimeUtils.hhmmToMinutes(from),
    endMinute: TimeUtils.hhmmToMinutes(to),
  });
  const person = (id: string) => ({ id, kind: StaffKind.PERSON });
  const resource = (id: string) => ({ id, kind: StaffKind.RESOURCE });
  const noBounds = { nearbyShifts: [], visits: [], timezone: 'Europe/Minsk' };

  it('takes the grid from the shifts nearby on a day off', () => {
    const result = compute.computeViewAndClosedTime(['2026-11-23'], [], [], {
      ...noBounds,
      nearbyShifts: [
        shift('david', '2026-11-16', '10:00', '20:00'),
        shift('vlad', '2026-11-30', '09:30', '21:00'),
      ],
    });
    expect(result).toMatchObject({ minTime: '09:30', maxTime: '21:00' });
    // The whole day is closed: nobody works.
    expect(result.closedTime).toEqual([
      { date: '2026-11-23', startTime: '09:30', endTime: '21:00' },
    ]);
  });

  it('shows 09:00-21:00 without any shifts around', () => {
    expect(
      compute.computeViewAndClosedTime(['2026-11-23'], [], [], noBounds),
    ).toMatchObject({ minTime: '09:00', maxTime: '21:00' });
  });

  it('widens the grid to visits outside the shifts, in the location zone', () => {
    const result = compute.computeViewAndClosedTime(
      ['2026-11-22'],
      [shift('david', '2026-11-22', '10:00', '19:00')],
      [person('david')],
      {
        ...noBounds,
        visits: [
          // 08:30-09:15 in Minsk.
          {
            startAt: new Date('2026-11-22T05:30:00Z'),
            endAt: new Date('2026-11-22T06:15:00Z'),
          },
          // 22:00 to 00:30 of the next day in Minsk: to the end of the day.
          {
            startAt: new Date('2026-11-22T19:00:00Z'),
            endAt: new Date('2026-11-22T21:30:00Z'),
          },
        ],
      },
    );
    expect(result).toMatchObject({ minTime: '08:30', maxTime: '23:59' });
  });

  it('closes a staff column on a day without a shift while the location is open', () => {
    const result = compute.computeViewAndClosedTime(
      ['2026-11-20'],
      [
        shift('david', '2026-11-20', '10:00', '21:00'),
        shift('artur', '2026-11-21', '10:00', '21:00'),
      ],
      [person('artur'), person('david')],
      noBounds,
    );
    expect(result).toMatchObject({ minTime: '10:00', maxTime: '21:00' });
    expect(result.closedTime).toEqual([]);
    expect(result.staffClosedTime).toEqual([
      {
        staffId: 'artur',
        kind: StaffKind.PERSON,
        date: '2026-11-20',
        startTime: '10:00',
        endTime: '21:00',
      },
    ]);
  });

  it('closes the part of the view outside a shorter shift', () => {
    const result = compute.computeViewAndClosedTime(
      ['2026-11-22'],
      [
        shift('david', '2026-11-22', '11:00', '19:00'),
        shift('vlad', '2026-11-22', '10:00', '21:00'),
      ],
      [person('david'), resource('vlad')],
      noBounds,
    );
    expect(result.staffClosedTime).toEqual([
      {
        staffId: 'david',
        kind: StaffKind.PERSON,
        date: '2026-11-22',
        startTime: '10:00',
        endTime: '11:00',
      },
      {
        staffId: 'david',
        kind: StaffKind.PERSON,
        date: '2026-11-22',
        startTime: '19:00',
        endTime: '21:00',
      },
    ]);
  });
});
