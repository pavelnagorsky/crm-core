import { SlotConflictReason } from '../enums/slot-conflict-reason.enum.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { Interval } from '../interfaces/calendar-types.interface.js';
import { SlotEngine } from './slot-engine.js';

const engine = new SlotEngine();
const date = '2026-11-10';
const shiftOf = (staffId: string, from: string, to: string) => ({
  staffId,
  date: new Date(date),
  startTime: new Date(`1970-01-01T${from}:00Z`),
  endTime: new Date(`1970-01-01T${to}:00Z`),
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
): AvailabilityWindow => ({
  dates: [date],
  shifts: new Map(
    shifts.map((shift) => [shift.staffId, new Map([[date, shift]])]),
  ),
  bookings,
  blocks,
});

describe('SlotEngine starts', () => {
  describe('one service', () => {
    const candidatesByService = new Map([
      ['cut', [{ id: 'anna' }, { id: 'boris' }]],
    ]);
    const shifts = [
      shiftOf('anna', '10:00', '12:00'),
      shiftOf('boris', '10:30', '12:00'),
    ];
    const request = (earliestMinute = 0) => ({
      items: [{ serviceId: 'cut', stage: 0, durationMinutes: 60 }],
      candidatesByService,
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
      { serviceId: 'cut', stage: 0, durationMinutes: 60 },
      { serviceId: 'color', stage: 1, durationMinutes: 60 },
    ];
    const candidatesByService = new Map([
      ['cut', [{ id: 'anna' }, { id: 'boris' }]],
      ['color', [{ id: 'boris' }, { id: 'carl' }]],
    ]);
    const shifts = [
      shiftOf('anna', '10:00', '13:00'),
      shiftOf('boris', '10:00', '13:00'),
      shiftOf('carl', '10:00', '13:00'),
    ];
    const starts = (mode: string, bookings = busy(), earliestMinute = 0) =>
      engine.starts(windowOf(shifts, bookings), date, {
        items:
          mode === 'PARALLEL' ? items.map((item) => ({ ...item, stage: 0 })) : items,
        candidatesByService,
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

  it('names a visit, a block, working hours and a missing shift', () => {
    expect(engine.conflict(window, 'anna', date, 690, 750)).toEqual({
      reason: SlotConflictReason.BOOKING,
      start: 720,
      end: 780,
    });
    expect(engine.conflict(window, 'anna', date, 880, 920)).toEqual({
      reason: SlotConflictReason.BLOCK,
      start: 900,
      end: 960,
    });
    expect(engine.conflict(window, 'anna', date, 1050, 1110)).toEqual({
      reason: SlotConflictReason.OUTSIDE_SCHEDULE,
      start: 1080,
      end: 1110,
    });
    expect(engine.conflict(window, 'boris', date, 600, 660)).toEqual({
      reason: SlotConflictReason.NO_SHIFT,
      start: 600,
      end: 660,
    });
    expect(engine.conflict(window, 'anna', date, 600, 660)).toBeNull();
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
