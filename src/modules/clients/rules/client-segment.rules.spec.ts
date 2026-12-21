import {
  averageIntervalDays,
  clientActivityDates,
  sleepingDays,
} from './client-segment.rules.js';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';

const TODAY = '2026-12-08';

describe('averageIntervalDays', () => {
  it('is null before two visits and when both fall on one day', () => {
    expect(averageIntervalDays('2026-01-01', '2026-01-01', 1)).toBeNull();
    expect(averageIntervalDays(null, null, 0)).toBeNull();
    expect(averageIntervalDays('2026-01-01', '2026-01-01', 2)).toBeNull();
  });

  it('divides the days by the gaps between visits', () => {
    expect(averageIntervalDays('2026-01-01', '2026-01-31', 4)).toBe(10);
    expect(averageIntervalDays('2026-01-01', '2026-01-31', 3)).toBe(15);
  });

  it('counts across a leap day and a year end', () => {
    expect(averageIntervalDays('2028-02-28', '2028-03-01', 2)).toBe(2);
    expect(averageIntervalDays('2026-12-20', '2027-01-09', 2)).toBe(20);
  });
});

describe('clientActivityDates', () => {
  it('sleeps after two own intervals and is gone after 180 days', () => {
    expect(clientActivityDates('2025-12-02', '2026-01-01', 4)).toEqual({
      avgIntervalDays: 10,
      sleepingFrom: '2026-01-21',
      goneFrom: '2026-06-30',
    });
  });

  it('sleeps after 60 days with one visit', () => {
    expect(clientActivityDates('2026-01-01', '2026-01-01', 1)).toEqual({
      avgIntervalDays: null,
      sleepingFrom: '2026-03-02',
      goneFrom: '2026-06-30',
    });
  });

  it('waits 60 days with two visits close to each other', () => {
    expect(clientActivityDates('2026-12-01', '2026-12-04', 2)).toMatchObject({
      avgIntervalDays: 3,
      sleepingFrom: '2027-02-02',
    });
  });

  it('waits two intervals with two visits far apart', () => {
    expect(clientActivityDates('2026-01-01', '2026-02-10', 2)).toMatchObject({
      avgIntervalDays: 40,
      sleepingFrom: '2026-05-01',
    });
  });

  it('takes the own interval from three visits, however short', () => {
    expect(clientActivityDates('2026-12-01', '2026-12-07', 3)).toMatchObject({
      avgIntervalDays: 3,
      sleepingFrom: '2026-12-13',
    });
  });

  it('has no dates without visits', () => {
    expect(clientActivityDates(null, null, 0)).toEqual({
      avgIntervalDays: null,
      sleepingFrom: null,
      goneFrom: null,
    });
  });

  it('crosses a year end and a leap day', () => {
    expect(clientActivityDates('2027-12-31', '2027-12-31', 1)).toMatchObject({
      sleepingFrom: '2028-02-29',
    });
  });
});

describe('sleepingDays', () => {
  it('counts days only for sleeping and gone clients', () => {
    expect(
      sleepingDays('2026-09-25', ClientActivitySegment.SLEEPING, TODAY),
    ).toBe(74);
    expect(sleepingDays('2026-09-25', ClientActivitySegment.ONE_TIME, TODAY)).toBeNull();
    expect(sleepingDays(null, ClientActivitySegment.GONE, TODAY)).toBeNull();
  });
});
