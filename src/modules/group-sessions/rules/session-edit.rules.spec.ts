import { GroupSeries, GroupSession } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSessionScope } from '../enums/group-session-scope.enum.js';
import { SessionChange } from '../interfaces/session-change.interface.js';
import { planSessionEdit } from './session-edit.rules.js';

const TIMEZONE = 'Europe/Minsk';
const at = (date: string, time: string) =>
  TimeUtils.localToUtc(`${date}T${time}:00`, TIMEZONE);
const NOW = at('2026-12-01', '10:00');

describe('planSessionEdit', () => {
  const session = (date: string, time = '18:00') =>
    ({
      id: date,
      staffId: 'anna',
      seats: 12,
      startAt: at(date, time),
      endAt: new Date(at(date, time).getTime() + 60 * 60_000),
      seriesDate: TimeUtils.dateOnly(date),
    }) as GroupSession;
  // 2026-12-01 is a Tuesday.
  const sessions = ['2026-12-01', '2026-12-03', '2026-12-08', '2026-12-10'].map(
    (date) => session(date),
  );
  const series = {
    staffId: 'anna',
    weekdays: [2, 4],
    startMinute: 18 * 60,
    durationMinutes: 60,
    seats: 12,
    startsOn: TimeUtils.dateOnly('2026-12-01'),
    endsOn: null,
    generatedUntil: TimeUtils.dateOnly('2026-12-13'),
  } as GroupSeries;
  const plan = (
    change: Omit<SessionChange, 'scope'>,
    closed: string[] = [],
    rows = { session: sessions[0], series: series as GroupSeries | null, sessions },
  ) =>
    planSessionEdit(
      rows,
      {
        scope: rows.series ? GroupSessionScope.FOLLOWING : GroupSessionScope.THIS,
        ...change,
      },
      TIMEZONE,
      NOW,
      new Set(closed),
    );
  const days = (items: { seriesDate: string | null }[]) =>
    items.map((item) => item.seriesDate);

  it('moves one session inside its day and keeps its length', () => {
    const [first] = sessions;
    const result = plan({ startMinute: 19 * 60 + 30 }, [], {
      session: first,
      series: null,
      sessions: [first],
    });
    expect(result).toMatchObject({ dropped: [], added: [], series: null });
    expect(result.changed).toEqual([
      {
        session: first,
        next: {
          staffId: 'anna',
          seats: 12,
          startAt: at('2026-12-01', '19:30'),
          endAt: at('2026-12-01', '20:30'),
        },
        kinds: ['TIME'],
      },
    ]);
  });

  it('gives every following session the new time, staff member and seats, and the rule with them', () => {
    const result = plan({ startMinute: 600, staffId: 'oleg', seats: 8 });
    expect(result.changed).toHaveLength(4);
    expect(
      result.changed.every((item) => item.kinds.join() === 'TIME,STAFF,SEATS'),
    ).toBe(true);
    expect(result.series).toMatchObject({
      kinds: ['TIME', 'STAFF', 'SEATS'],
      data: { startMinute: 600, staffId: 'oleg', seats: 8 },
    });
  });

  it('changes nothing when the values are the same', () => {
    expect(plan({ startMinute: 18 * 60, seats: 12, weekdays: [4, 2] })).toEqual({
      changed: [],
      dropped: [],
      added: [],
      series: null,
    });
  });

  it('drops the days out of the new rule and adds the new ones but closed and past', () => {
    const result = plan({ weekdays: [4, 3], startMinute: 9 * 60 }, ['2026-12-09']);
    expect(result.dropped.map((item) => item.id)).toEqual([
      '2026-12-01',
      '2026-12-08',
    ]);
    expect(result.changed.map((item) => item.session.id)).toEqual([
      '2026-12-03',
      '2026-12-10',
    ]);
    expect(days(result.added)).toEqual(['2026-12-02']);
    expect(result.added[0].startAt).toEqual(at('2026-12-02', '09:00'));
    expect(result.series).toMatchObject({
      kinds: ['TIME', 'WEEKDAYS'],
      data: { weekdays: [3, 4] },
    });
    // 2026-12-01 10:00 is now: a new session today at 9:00 would be in the past.
    expect(
      days(plan({ weekdays: [2, 1], startMinute: 9 * 60 }).added),
    ).toEqual(['2026-12-07']);
  });

  it('drops the sessions past an earlier last day and lets the generator start from it', () => {
    const result = plan({ endsOn: '2026-12-03' });
    expect(result.dropped.map((item) => item.id)).toEqual([
      '2026-12-08',
      '2026-12-10',
    ]);
    expect(result.series?.data).toEqual({
      endsOn: TimeUtils.dateOnly('2026-12-03'),
      generatedUntil: TimeUtils.dateOnly('2026-12-03'),
    });
  });

  it('leaves a later last day to the generator', () => {
    const result = plan({ endsOn: '2027-12-03' });
    expect(result).toMatchObject({ changed: [], dropped: [], added: [] });
    expect(result.series?.data).toEqual({
      endsOn: TimeUtils.dateOnly('2027-12-03'),
    });
  });
});
