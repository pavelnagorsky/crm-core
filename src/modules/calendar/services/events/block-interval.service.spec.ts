import { CalendarEventRepeatType } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { CalendarCalculator } from '../../calculators/calendar.calculator.js';
import { BlockConflictsRequestDto } from '../../dto/block-conflicts-request.dto.js';
import { BlockIntervalService } from './block-interval.service.js';

function setup(cancelled: Date[] = []) {
  const db = {
    calendarEventCancelledOccurrence: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          cancelled.map((occurrenceDate) => ({ occurrenceDate })),
        ),
    },
  };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const service = new BlockIntervalService(
    testDb(db),
    locations as never,
    new CalendarCalculator(),
  );
  return { service, db };
}

const iso = (date: Date) => date.toISOString();

describe('BlockIntervalService', () => {
  it('reads a one-time block in the location wall time, per staff member', async () => {
    const { service, db } = setup();
    const intervals = await service.expand('location', {
      startDateTime: '2026-12-10T14:00:00',
      endDateTime: '2026-12-10T16:00:00',
      repeatType: CalendarEventRepeatType.NONE,
      staffIds: ['anna', 'ira'],
    } as BlockConflictsRequestDto);
    expect(intervals).toEqual([
      {
        staffId: 'anna',
        startAt: new Date('2026-12-10T11:00:00.000Z'),
        endAt: new Date('2026-12-10T13:00:00.000Z'),
      },
      {
        staffId: 'ira',
        startAt: new Date('2026-12-10T11:00:00.000Z'),
        endAt: new Date('2026-12-10T13:00:00.000Z'),
      },
    ]);
    expect(db.calendarEventCancelledOccurrence.findMany).not.toHaveBeenCalled();
  });

  it('unrolls a weekly repeat on its days for 90 days, the whole location without staff', async () => {
    const { service } = setup();
    // Mondays and Wednesdays 14:00-15:00 in Minsk, from Monday 7 December.
    const intervals = await service.expand('location', {
      startDateTime: '2026-12-07T14:00:00',
      endDateTime: '2026-12-07T15:00:00',
      repeatType: CalendarEventRepeatType.WEEKLY,
      daysMask: '1010000',
    } as BlockConflictsRequestDto);
    expect(intervals.every((interval) => interval.staffId === null)).toBe(true);
    const starts = intervals.map((interval) => iso(interval.startAt)).sort();
    expect(starts.slice(0, 3)).toEqual([
      '2026-12-07T11:00:00.000Z',
      '2026-12-09T11:00:00.000Z',
      '2026-12-14T11:00:00.000Z',
    ]);
    // 90 days from 7 December end on 6 March: the last Wednesday is 3 March.
    expect(starts.at(-1)).toBe('2027-03-03T11:00:00.000Z');
    expect(intervals[0].endAt.getTime() - intervals[0].startAt.getTime()).toBe(
      3_600_000,
    );
  });

  it('stops a repeat at its end date', async () => {
    const { service } = setup();
    const intervals = await service.expand('location', {
      startDateTime: '2026-12-07T14:00:00',
      endDateTime: '2026-12-07T15:00:00',
      repeatType: CalendarEventRepeatType.WEEKLY,
      daysMask: '1111111',
      repeatUntil: '2026-12-09',
      staffIds: ['anna'],
    } as BlockConflictsRequestDto);
    expect(intervals.map((interval) => iso(interval.startAt)).sort()).toEqual([
      '2026-12-07T11:00:00.000Z',
      '2026-12-08T11:00:00.000Z',
      '2026-12-09T11:00:00.000Z',
    ]);
  });

  it('keeps the dates the edited block already skips', async () => {
    const { service, db } = setup([new Date('2026-12-08T00:00:00.000Z')]);
    const intervals = await service.expand('location', {
      startDateTime: '2026-12-07T14:00:00',
      endDateTime: '2026-12-07T15:00:00',
      repeatType: CalendarEventRepeatType.WEEKLY,
      daysMask: '1111111',
      repeatUntil: '2026-12-09',
      excludeEventId: 'block-1',
    } as BlockConflictsRequestDto);
    expect(db.calendarEventCancelledOccurrence.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ eventId: 'block-1' }),
      }),
    );
    expect(intervals.map((interval) => iso(interval.startAt)).sort()).toEqual([
      '2026-12-07T11:00:00.000Z',
      '2026-12-09T11:00:00.000Z',
    ]);
  });
});
