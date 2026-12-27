import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ActivityDay } from '../interfaces/activity-day.interface.js';
import { StageFacts } from '../interfaces/stage-facts.interface.js';
import {
  everWorked,
  resolveBusinessStage,
  stageHistory,
} from './business-stage.rules.js';

const now = new Date('2026-06-30T10:00:00Z');
const ago = (days: number) => TimeUtils.addDaysStr('2026-06-30', -days);
const day = (daysAgo: number, bookings: number, sales = 0): ActivityDay => ({
  day: ago(daysAgo),
  bookings,
  online: 0,
  sales,
});
const stage = (days: ActivityDay[], extra: Partial<StageFacts> = {}) =>
  resolveBusinessStage(
    {
      days,
      lastActivityDay: days.at(-1)?.day ?? null,
      launched: false,
      everWorked: false,
      ...extra,
    },
    now,
  );

describe('resolveBusinessStage', () => {
  it('works from 5 bookings and sales over 3 days of the last 14', () => {
    expect(stage([day(13, 1, 1), day(5, 2), day(0, 0, 1)])).toBe('WORKING');
  });

  it('does not work with 4 actions', () => {
    expect(stage([day(13, 2), day(5, 1), day(0, 1)])).toBe('STARTING');
  });

  it('does not work with 2 active days', () => {
    expect(stage([day(13, 20), day(0, 20)])).toBe('STARTING');
  });

  it('does not count the day 14 days ago', () => {
    expect(stage([day(14, 2), day(5, 2), day(0, 1)])).toBe('STARTING');
  });

  it('is quiet when the last activity is more than 14 days ago', () => {
    expect(stage([day(15, 1)])).toBe('QUIET');
    expect(stage([day(14, 1)])).toBe('STARTING');
  });

  it('is quiet as soon as a business that has worked stops working', () => {
    expect(stage([day(1, 1)], { everWorked: true })).toBe('QUIET');
  });

  it('is starting after the launch and not launched without it', () => {
    expect(stage([], { launched: true })).toBe('STARTING');
    expect(stage([])).toBe('NOT_LAUNCHED');
  });
});

describe('everWorked', () => {
  it('finds a working window of 14 days and no longer one', () => {
    expect(everWorked([day(100, 3), day(99, 1), day(87, 1)])).toBe(true);
    expect(everWorked([day(100, 3), day(99, 1), day(86, 1)])).toBe(false);
  });
});

describe('stageHistory', () => {
  it('starts a quiet stage when the business stopped working, not today', () => {
    expect(
      stageHistory([day(100, 3), day(99, 1), day(98, 1)], null, now),
    ).toEqual(
      // The window drops the first day 14 days after it.
      { stage: 'QUIET', sinceDay: ago(86), everWorked: true },
    );
  });

  it('starts the silence of a business that never worked 15 days after its last day', () => {
    expect(stageHistory([day(40, 1)], ago(50), now)).toEqual({
      stage: 'QUIET',
      sinceDay: ago(25),
      everWorked: false,
    });
  });

  it('is starting since the launch without activity, and nothing before it', () => {
    expect(stageHistory([], ago(7), now)).toMatchObject({
      stage: 'STARTING',
      sinceDay: ago(7),
    });
    expect(stageHistory([], null, now)).toMatchObject({
      stage: 'NOT_LAUNCHED',
      sinceDay: null,
    });
  });

  it('takes a day ahead of UTC', () => {
    expect(
      stageHistory([day(1, 3), day(0, 1), day(-1, 1)], null, now),
    ).toMatchObject({ stage: 'WORKING', sinceDay: ago(-1) });
  });
});
