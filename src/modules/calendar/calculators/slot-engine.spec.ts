import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SlotConflictReason } from '../enums/slot-conflict-reason.enum.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { Interval } from '../interfaces/calendar-types.interface.js';
import { SlotEngine } from './slot-engine.js';

const engine = new SlotEngine();
const date = '2026-11-10';
const shiftOf = (staffId: string, from: string, to: string) => ({
  staffId,
  date,
  startMinute: TimeUtils.hhmmToMinutes(from),
  endMinute: TimeUtils.hhmmToMinutes(to),
});
const busy = (
  ...entries: [string, number, number][]
): Map<string, Map<string, Interval[]>> => {
  const index = new Map<string, Map<string, Interval[]>>();
  for (const [staffId, start, end] of entries) {
    const byDate = index.get(staffId) ?? new Map<string, Interval[]>();
    byDate.set(date, [...(byDate.get(date) ?? []), { start, end }]);
    index.set(staffId, byDate);
  }
  return index;
};
const windowOf = (
  shifts: ReturnType<typeof shiftOf>[],
  bookings = busy(),
  blocks = busy(),
  sessions = busy(),
): AvailabilityWindow => ({
  dates: [date],
  shifts: new Map(
    shifts.map((shift) => [shift.staffId, new Map([[date, shift]])]),
  ),
  bookings,
  sessions,
  blocks,
});

describe('SlotEngine starts', () => {
  describe('one service', () => {
    const candidatesByLine = [[{ id: 'anna' }, { id: 'boris' }]];
    const shifts = [
      shiftOf('anna', '10:00', '12:00'),
      shiftOf('boris', '10:30', '12:00'),
    ];
    const request = (earliestMinute = 0) => ({
      items: [
        { serviceId: 'cut', stage: 0, serviceMinutes: 60, bufferMinutes: 0, people: 1 },
      ],
      candidatesByLine,
      earliestMinute,
      interval: 30,
    });

    it('lists who is free for every slot start', () => {
      const starts = engine.starts(
        windowOf(shifts, busy(['anna', 690, 720])),
        date,
        request(),
      );
      expect(starts).toEqual([
        { minute: 600, freeStaffIds: [['anna']] },
        { minute: 630, freeStaffIds: [['anna', 'boris']] },
        { minute: 660, freeStaffIds: [['boris']] },
      ]);
    });

    it('treats a group session like a visit', () => {
      expect(
        engine.starts(
          windowOf(shifts, busy(), busy(), busy(['anna', 690, 720])),
          date,
          request(),
        ),
      ).toEqual(
        engine.starts(
          windowOf(shifts, busy(['anna', 690, 720])),
          date,
          request(),
        ),
      );
    });

    it('treats a block like a visit', () => {
      expect(
        engine.starts(
          windowOf(shifts, busy(), busy(['anna', 690, 720])),
          date,
          request(),
        ),
      ).toEqual(
        engine.starts(
          windowOf(shifts, busy(['anna', 690, 720])),
          date,
          request(),
        ),
      );
    });

    it('skips starts before the earliest minute', () => {
      const starts = engine.starts(windowOf(shifts), date, request(11 * 60));
      expect(starts.map((slot) => slot.minute)).toEqual([660]);
    });

    it('stops at the limit', () => {
      expect(engine.starts(windowOf(shifts), date, request(), 1)).toEqual([
        { minute: 600, freeStaffIds: [['anna']] },
      ]);
    });

    it('has no starts without a shift', () => {
      expect(engine.starts(windowOf([]), date, request())).toEqual([]);
    });
  });

  describe('several services', () => {
    const items = [
      { serviceId: 'cut', stage: 0, serviceMinutes: 60, bufferMinutes: 0, people: 1 },
      { serviceId: 'color', stage: 1, serviceMinutes: 60, bufferMinutes: 0, people: 1 },
    ];
    const candidatesByLine = [
      [{ id: 'anna' }, { id: 'boris' }],
      [{ id: 'boris' }, { id: 'carl' }],
    ];
    const shifts = [
      shiftOf('anna', '10:00', '13:00'),
      shiftOf('boris', '10:00', '13:00'),
      shiftOf('carl', '10:00', '13:00'),
    ];
    const starts = (mode: string, bookings = busy(), earliestMinute = 0) =>
      engine.starts(windowOf(shifts, bookings), date, {
        items:
          mode === 'PARALLEL'
            ? items.map((item) => ({ ...item, stage: 0 }))
            : items,
        candidatesByLine,
        earliestMinute,
        interval: 60,
      });

    it('lists the free staff of each item at its own time', () => {
      expect(starts('SEQUENTIAL', busy(['anna', 600, 660]))).toEqual([
        // Anna is busy 10:00-11:00: the cut at 10:00 is Boris's, color 11:00 either of two.
        { minute: 600, freeStaffIds: [['boris'], ['boris', 'carl']] },
        {
          minute: 660,
          freeStaffIds: [
            ['anna', 'boris'],
            ['boris', 'carl'],
          ],
        },
      ]);
    });

    it('offers a start only when every item has someone free', () => {
      expect(
        starts('SEQUENTIAL', busy(['carl', 660, 780], ['boris', 660, 780])),
      ).toEqual([]);
    });

    it('needs distinct staff in a parallel visit, and still lists every free candidate', () => {
      expect(starts('PARALLEL', busy(['anna', 0, 1440]))).toEqual([
        { minute: 600, freeStaffIds: [['boris'], ['boris', 'carl']] },
        { minute: 660, freeStaffIds: [['boris'], ['boris', 'carl']] },
        { minute: 720, freeStaffIds: [['boris'], ['boris', 'carl']] },
      ]);
    });

    it('rejects a parallel start where both items could only use one staff member', () => {
      expect(
        starts('PARALLEL', busy(['anna', 0, 1440], ['carl', 0, 1440])),
      ).toEqual([]);
    });
  });
});

describe('SlotEngine conflict', () => {
  const window = windowOf(
    [shiftOf('anna', '10:00', '18:00')],
    busy(['anna', 720, 780]),
    busy(['anna', 900, 960]),
  );

  const line = (minutes: number, buffer = 0) => ({
    serviceMinutes: minutes,
    bufferMinutes: buffer,
  });

  it('names a visit, a block, working hours and a missing shift', () => {
    expect(
      engine.conflict(window, 'anna', date, 690, line(60)).conflict,
    ).toEqual({
      reason: SlotConflictReason.BOOKING,
      start: 720,
      end: 780,
    });
    expect(
      engine.conflict(window, 'anna', date, 880, line(40)).conflict,
    ).toEqual({
      reason: SlotConflictReason.BLOCK,
      start: 900,
      end: 960,
    });
    expect(
      engine.conflict(window, 'anna', date, 1050, line(60)).conflict,
    ).toEqual({
      reason: SlotConflictReason.OUTSIDE_SCHEDULE,
      start: 1080,
      end: 1110,
    });
    expect(
      engine.conflict(window, 'boris', date, 600, line(60)).conflict,
    ).toEqual({
      reason: SlotConflictReason.NO_SHIFT,
      start: 600,
      end: 660,
    });
    expect(engine.conflict(window, 'anna', date, 600, line(60))).toEqual({
      conflict: null,
      end: 660,
    });
  });

  it('names a group session the staff member leads', () => {
    const led = windowOf(
      [shiftOf('anna', '10:00', '18:00')],
      busy(),
      busy(),
      busy(['anna', 720, 780]),
    );
    expect(engine.conflict(led, 'anna', date, 690, line(60)).conflict).toEqual({
      reason: SlotConflictReason.GROUP_SESSION,
      start: 720,
      end: 780,
    });
    expect(engine.conflict(led, 'anna', date, 780, line(60)).conflict).toBeNull();
  });

  it('finds what takes the time of a group session, with or without a shift', () => {
    const held = windowOf(
      [],
      busy(['anna', 720, 780]),
      busy(['boris', 720, 780]),
      busy(['vera', 720, 780]),
    );
    const at = (staffId: string, from: string, to: string) =>
      engine.busyWith(
        held,
        {
          staffId,
          startAt: TimeUtils.localToUtc(`${date}T${from}:00`, 'Europe/Minsk'),
          endAt: TimeUtils.localToUtc(`${date}T${to}:00`, 'Europe/Minsk'),
        },
        'Europe/Minsk',
      );
    expect(at('anna', '12:30', '13:30')?.reason).toBe(
      SlotConflictReason.BOOKING,
    );
    expect(at('boris', '11:30', '12:30')?.reason).toBe(
      SlotConflictReason.BLOCK,
    );
    expect(at('vera', '11:00', '14:00')?.reason).toBe(
      SlotConflictReason.GROUP_SESSION,
    );
    expect(at('anna', '11:00', '12:00')).toBeNull();
    expect(at('anna', '13:00', '14:00')).toBeNull();
  });

  it('cuts the buffer at the shift end: only the service must fit in the shift', () => {
    // 16:00-18:00 with a 10 minute cleanup ends at 18:00, the end of the shift.
    expect(engine.conflict(window, 'anna', date, 960, line(120, 10))).toEqual({
      conflict: null,
      end: 1080,
    });
    // 16:30-18:30: the service itself runs past the shift.
    expect(
      engine.conflict(window, 'anna', date, 990, line(120, 10)).conflict,
    ).toEqual({
      reason: SlotConflictReason.OUTSIDE_SCHEDULE,
      start: 1080,
      end: 1110,
    });
    // Inside the shift the buffer still has to be clear: 11:00-12:00 + 10 runs into the 12:00 visit.
    expect(
      engine.conflict(window, 'anna', date, 660, line(60, 10)).conflict,
    ).toEqual({ reason: SlotConflictReason.BOOKING, start: 720, end: 780 });
  });
});

describe('SlotEngine isFree', () => {
  const window = windowOf(
    [shiftOf('anna', '10:00', '18:00')],
    busy(['anna', 720, 780]),
  );
  const at = (hhmm: string) => new Date(`${date}T${hhmm}:00Z`);

  it('checks the shift and the time taken on the local day', () => {
    expect(engine.isFree(window, 'anna', at('10:00'), at('12:00'), 'UTC')).toBe(
      true,
    );
    expect(engine.isFree(window, 'anna', at('11:30'), at('12:30'), 'UTC')).toBe(
      false,
    );
    expect(engine.isFree(window, 'anna', at('17:30'), at('18:30'), 'UTC')).toBe(
      false,
    );
    expect(engine.isFree(window, 'anna', at('13:00'), at('13:00'), 'UTC')).toBe(
      false,
    );
  });
});

describe('SlotEngine at the close (docs/resources-rental-tech.md, 5.1)', () => {
  // A club open till midnight, a game of 2 hours with a 10 minute cleanup.
  const window = windowOf([shiftOf('table', '10:00', '24:00')]);
  const game = { serviceMinutes: 120, bufferMinutes: 10 };
  const timezone = 'Europe/Minsk';
  const at = (time: string) =>
    TimeUtils.localToUtc(`${date}T${time}:00`, timezone);

  it('offers 22:00-24:00 and not 22:30-24:30', () => {
    const starts = engine.starts(window, date, {
      items: [{ serviceId: 'pool', stage: 0, people: 1, ...game }],
      candidatesByLine: [[{ id: 'table' }]],
      earliestMinute: 1260,
      interval: 30,
    });
    expect(starts.map((start) => start.minute)).toEqual([1260, 1290, 1320]);
  });

  it('the check under the locks takes the 22:00 game with the end it stores', () => {
    const end = engine.lineEnd(window, 'table', at('22:00'), game, timezone);
    expect(end).toEqual(TimeUtils.localToUtc('2026-11-11T00:00:00', timezone));
    expect(engine.isFree(window, 'table', at('22:00'), end, timezone)).toBe(
      true,
    );
    const late = engine.lineEnd(window, 'table', at('22:30'), game, timezone);
    expect(engine.isFree(window, 'table', at('22:30'), late, timezone)).toBe(
      false,
    );
  });

  it('gives the cleanup back away from the close', () => {
    expect(
      engine.lineEnd(window, 'table', at('18:00'), game, timezone),
    ).toEqual(at('20:10'));
  });

  it('moves a game to the close with its buffer cut, and back with it whole', () => {
    const booked = {
      id: 'item',
      serviceId: 'pool',
      staffId: 'table',
      startAt: at('18:00'),
      endAt: at('20:10'),
      timing: game,
    };
    const starts = engine.rescheduleStarts(
      window,
      date,
      [booked],
      at('00:00'),
      60,
      timezone,
    );
    expect(starts).toContain(1320);
    expect(starts).not.toContain(1380);
  });
});
