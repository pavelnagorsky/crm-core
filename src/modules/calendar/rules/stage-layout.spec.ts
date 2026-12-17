import { BookingSchedulingService } from '../../bookings/services/booking-scheduling.service.js';
import { BookingLineSnapshot } from '../../bookings/interfaces/booking-line-snapshot.interface.js';
import { SlotEngine } from '../calculators/slot-engine.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { assignStaff } from './assign-staff.js';
import {
  assertDenseStages,
  hasSharedStage,
  normalizeStages,
  stageLayout,
} from './stage-layout.js';

const DATE = '2026-12-21';

function timeOf(minute: number): Date {
  return new Date(Date.UTC(1970, 0, 1, 0, minute));
}

function window(staff: Record<string, [number, number][]>): AvailabilityWindow {
  const ids = Object.keys(staff);
  return {
    dates: [DATE],
    shifts: new Map(
      ids.map((id) => [
        id,
        new Map([
          [
            DATE,
            {
              staffId: id,
              date: new Date(DATE),
              startTime: timeOf(540),
              endTime: timeOf(1080),
            },
          ],
        ]),
      ]),
    ),
    bookings: new Map(
      ids.map((id) => [
        id,
        new Map([[DATE, staff[id].map(([start, end]) => ({ start, end }))]]),
      ]),
    ),
    blocks: new Map(),
  };
}

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length <= 1) return [[...values]];
  return values.flatMap((value, index) =>
    permutations([...values.slice(0, index), ...values.slice(index + 1)]).map(
      (rest) => [value, ...rest],
    ),
  );
}

describe('stageLayout', () => {
  it('starts each stage when the longest line of the one before ends', () => {
    expect(
      stageLayout([
        { stage: 0, durationMinutes: 60 },
        { stage: 0, durationMinutes: 90 },
        { stage: 1, durationMinutes: 30 },
        { stage: 2, durationMinutes: 45 },
      ]),
    ).toEqual({ offsets: [0, 90, 120], envelope: 165 });
  });

  it('makes stage numbers dense and refuses gaps in a request', () => {
    expect(normalizeStages([3, 1, 3, 7])).toEqual([1, 0, 1, 2]);
    expect(() => assertDenseStages([0, 2])).toThrow(
      expect.objectContaining({ errorCode: 'BOOKING_STAGES_INVALID' }),
    );
    expect(() => assertDenseStages([1, 0, 1])).not.toThrow();
    expect(hasSharedStage([0, 1, 1])).toBe(true);
    expect(hasSharedStage([0, 1, 2])).toBe(false);
  });
});

describe('Staff by stage', () => {
  it('needs different staff for two lines of one stage: two people, one master - no time', () => {
    const starts = new SlotEngine().starts(window({ anna: [] }), DATE, {
      items: [
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
      ],
      candidatesByLine: [[{ id: 'anna' }], [{ id: 'anna' }]],
      earliestMinute: 0,
      interval: 30,
    });
    expect(starts).toEqual([]);
  });

  it('company of two on one service with one free master: no slots', () => {
    const starts = new SlotEngine().starts(window({ anna: [] }), DATE, {
      items: [
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
      ],
      candidatesByLine: [[{ id: 'anna' }], [{ id: 'anna' }]],
      earliestMinute: 0,
      interval: 30,
    });
    expect(starts).toEqual([]);
  });

  it('company of two on one service with two masters: slots exist and the people get different staff', () => {
    const both = [{ id: 'anna' }, { id: 'olga' }];
    const starts = new SlotEngine().starts(window({ anna: [], olga: [] }), DATE, {
      items: [
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
        { serviceId: 'manicure', stage: 0, durationMinutes: 60 },
      ],
      candidatesByLine: [both, both],
      earliestMinute: 0,
      interval: 30,
    });
    expect(starts.length).toBeGreaterThan(0);
    for (const start of starts) {
      const team = assignStaff(
        start.freeStaffIds.map((staffIds, line) => ({
          itemId: String(line),
          stage: 0,
          staffIds,
        })),
      )!;
      expect(team).not.toBeNull();
      expect(new Set(team.values()).size).toBe(2);
    }
  });

  it('lets a master go on to the next stage: massage then sauna by the same masseur', () => {
    const team = assignStaff([
      { itemId: 'massage', stage: 0, staffIds: ['oleg'] },
      { itemId: 'sauna', stage: 1, staffIds: ['oleg'] },
    ]);
    expect(team).toEqual(
      new Map([
        ['massage', 'oleg'],
        ['sauna', 'oleg'],
      ]),
    );
  });
});

describe('Order of lines inside a stage', () => {
  const lines: BookingLineSnapshot[] = [
    { id: 'a', title: 'A', durationMinutes: 60, bufferMinutes: 0, stage: 0, clientShare: true },
    { id: 'b', title: 'B', durationMinutes: 30, bufferMinutes: 10, stage: 0, clientShare: true },
    { id: 'c', title: 'C', durationMinutes: 45, bufferMinutes: 0, stage: 0, clientShare: true },
    { id: 'd', title: 'D', durationMinutes: 30, bufferMinutes: 0, stage: 1, clientShare: true },
  ];
  const startAt = new Date('2026-12-21T07:00:00.000Z');
  const scheduling = new BookingSchedulingService(null!, null!, null!, null!, null!);
  const intervalsById = (order: BookingLineSnapshot[], customEndAt: Date | null) => {
    const intervals = scheduling['intervals'](order, startAt, customEndAt);
    return new Map(order.map((line, index) => [line.id, intervals[index]]));
  };

  it('does not change the intervals', () => {
    const customEnd = new Date(startAt.getTime() + 75 * 60_000);
    for (const customEndAt of [null, customEnd]) {
      const expected = intervalsById(lines, customEndAt);
      for (const order of permutations(lines.slice(0, 3)))
        expect(intervalsById([...order, lines[3]], customEndAt)).toEqual(expected);
    }
  });

  it('does not change the free starts or the set of assigned staff', () => {
    const busy = window({ anna: [[600, 660]], olga: [], ira: [[720, 780]] });
    const candidates = new Map([
      ['a', [{ id: 'anna' }, { id: 'olga' }]],
      ['b', [{ id: 'olga' }, { id: 'ira' }]],
      ['c', [{ id: 'anna' }, { id: 'ira' }]],
    ]);
    const run = (order: string[]) =>
      new SlotEngine().starts(busy, DATE, {
        items: order.map((serviceId) => ({
          serviceId,
          stage: 0,
          durationMinutes: 60,
        })),
        candidatesByLine: order.map((serviceId) => candidates.get(serviceId)!),
        earliestMinute: 0,
        interval: 30,
      });
    const expected = run(['a', 'b', 'c']);
    expect(expected.length).toBeGreaterThan(0);
    for (const order of permutations(['a', 'b', 'c'])) {
      const starts = run(order);
      expect(starts.map((start) => start.minute)).toEqual(
        expected.map((start) => start.minute),
      );
      for (const [index, start] of starts.entries()) {
        const team = assignStaff(
          start.freeStaffIds.map((staffIds, line) => ({
            itemId: order[line],
            stage: 0,
            staffIds,
          })),
        )!;
        const expectedTeam = assignStaff(
          expected[index].freeStaffIds.map((staffIds, line) => ({
            itemId: ['a', 'b', 'c'][line],
            stage: 0,
            staffIds,
          })),
        )!;
        expect(new Set(team.values())).toEqual(new Set(expectedTeam.values()));
      }
    }
  });
});
