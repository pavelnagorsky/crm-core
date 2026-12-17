import { BookingSchedulingService } from '../../bookings/services/booking-scheduling.service.js';
import { BookingLineSnapshot } from '../../bookings/interfaces/booking-line-snapshot.interface.js';
import { SlotEngine } from '../calculators/slot-engine.js';
import { AvailabilityWindow } from '../interfaces/availability-window.interface.js';
import { CalendarSlotCandidate } from '../interfaces/calendar-slot-candidate.interface.js';
import { Interval } from '../interfaces/calendar-types.interface.js';
import { CalendarAvailabilityService } from '../services/availability/calendar-availability.service.js';
import { modeStages } from './stage-layout.js';

/**
 * Golden equivalence (docs/companies-groups-tech.md, 13.1): the stage layout gives the same
 * slots, intervals and manual checks as the old SEQUENTIAL / PARALLEL code, copied below. The
 * test goes away with Booking.executionMode (stage 2).
 */

type Mode = 'SEQUENTIAL' | 'PARALLEL';

interface Case {
  mode: Mode;
  items: { serviceId: string; durationMinutes: number }[];
  services: BookingLineSnapshot[];
  candidatesByService: Map<string, CalendarSlotCandidate[]>;
  window: AvailabilityWindow;
}

const DATE = '2026-12-21';
const CASES = 200;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCase(seed: number): Case {
  const next = random(seed);
  const pick = <T>(values: readonly T[]): T =>
    values[Math.floor(next() * values.length)];
  const mode: Mode = next() < 0.5 ? 'SEQUENTIAL' : 'PARALLEL';
  const staffIds = ['s1', 's2', 's3', 's4'].slice(0, 1 + Math.floor(next() * 4));
  const count = 1 + Math.floor(next() * 4);
  const services = Array.from({ length: count }, (_, index) => {
    const durationMinutes = pick([15, 30, 45, 60, 90]);
    const bufferMinutes = pick([0, 0, 5, 10]);
    return {
      id: next() < 0.2 && index > 0 ? 'svc0' : `svc${index}`,
      title: `Service ${index}`,
      durationMinutes,
      bufferMinutes,
    };
  });
  const stages = modeStages(count, mode === 'PARALLEL');
  const candidatesByService = new Map<string, CalendarSlotCandidate[]>();
  for (const service of services) {
    if (candidatesByService.has(service.id)) continue;
    const able = staffIds.filter(() => next() < 0.7);
    candidatesByService.set(
      service.id,
      (able.length ? able : [pick(staffIds)]).map((id) => ({ id })),
    );
  }
  const shifts = new Map(
    staffIds.map((id) => {
      const start = pick([480, 540, 600]);
      return [
        id,
        new Map([
          [
            DATE,
            {
              staffId: id,
              date: new Date(DATE),
              startTime: timeOf(start),
              endTime: timeOf(start + pick([360, 480, 600])),
            },
          ],
        ]),
      ] as const;
    }),
  );
  const busy = (): Map<string, Map<string, Interval[]>> =>
    new Map(
      staffIds.map((id) => {
        const intervals = Array.from(
          { length: Math.floor(next() * 3) },
          () => {
            const start = 480 + Math.floor(next() * 40) * 15;
            return { start, end: start + pick([30, 45, 60, 120]) };
          },
        );
        return [id, new Map([[DATE, intervals]])] as const;
      }),
    );
  return {
    mode,
    items: services.map((service) => ({
      serviceId: service.id,
      durationMinutes: service.durationMinutes + service.bufferMinutes,
    })),
    services: services.map((service, index) => ({
      ...service,
      stage: stages[index],
    })),
    candidatesByService,
    window: { dates: [DATE], shifts, bookings: busy(), blocks: busy() },
  };
}

/** A @db.Time value: the naive time on 1970-01-01 UTC. */
function timeOf(minute: number): Date {
  return new Date(Date.UTC(1970, 0, 1, 0, minute));
}

function hhmm(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

// ---- The old code, as it was before the stages ----

function legacyAssignStaff(
  items: readonly { itemId: string; staffIds: readonly string[] }[],
  distinct: boolean,
): Map<string, string> | null {
  if (items.some((item) => item.staffIds.length === 0)) return null;
  if (!distinct)
    return new Map(items.map((item) => [item.itemId, item.staffIds[0]]));
  const ordered = [...items].sort(
    (a, b) => a.staffIds.length - b.staffIds.length,
  );
  const owner = new Map<string, (typeof items)[number]>();
  const place = (item: (typeof items)[number], visited: Set<string>): boolean => {
    for (const id of item.staffIds)
      if (!visited.has(id) && !owner.has(id)) {
        owner.set(id, item);
        return true;
      }
    for (const id of item.staffIds) {
      if (visited.has(id)) continue;
      visited.add(id);
      const current = owner.get(id);
      if (!current || place(current, visited)) {
        owner.set(id, item);
        return true;
      }
    }
    return false;
  };
  for (const item of ordered) if (!place(item, new Set())) return null;
  return new Map([...owner].map(([id, item]) => [item.itemId, id]));
}

function legacyStarts(
  window: AvailabilityWindow,
  items: Case['items'],
  parallel: boolean,
  candidatesByService: Case['candidatesByService'],
  earliestMinute: number,
  interval: number,
) {
  const day = (id: string) => {
    const shift = window.shifts.get(id)?.get(DATE);
    if (!shift) return null;
    const toMinutes = (time: Date) =>
      time.getUTCHours() * 60 + time.getUTCMinutes();
    return {
      start: toMinutes(shift.startTime),
      end: toMinutes(shift.endTime),
      busy: [
        ...(window.bookings.get(id)?.get(DATE) ?? []),
        ...(window.blocks.get(id)?.get(DATE) ?? []),
      ],
    };
  };
  const days = new Map<string, NonNullable<ReturnType<typeof day>>>();
  for (const candidates of candidatesByService.values())
    for (const candidate of candidates) {
      const found = day(candidate.id);
      if (found && !days.has(candidate.id)) days.set(candidate.id, found);
    }
  if (days.size === 0) return [];
  const minStart = Math.min(...[...days.values()].map((d) => d.start));
  const maxEnd = Math.max(...[...days.values()].map((d) => d.end));
  let offset = 0;
  const placed = items.map((item) => {
    const start = parallel ? 0 : offset;
    offset += item.durationMinutes;
    return {
      start,
      duration: item.durationMinutes,
      candidates: candidatesByService.get(item.serviceId) ?? [],
    };
  });
  const envelope = parallel
    ? Math.max(...items.map((item) => item.durationMinutes))
    : offset;
  const fits = (d: NonNullable<ReturnType<typeof day>>, from: number, to: number) =>
    from >= d.start &&
    to <= d.end &&
    !d.busy.some((busy) => from < busy.end && to > busy.start);
  const starts: { minute: number; freeStaffIds: string[][] }[] = [];
  for (
    let minute = Math.ceil(Math.max(minStart, earliestMinute) / interval) * interval;
    minute + envelope <= maxEnd;
    minute += interval
  ) {
    const freeStaffIds = placed.map((item) =>
      item.candidates
        .filter((candidate) => {
          const d = days.get(candidate.id);
          return d && fits(d, minute + item.start, minute + item.start + item.duration);
        })
        .map((candidate) => candidate.id),
    );
    const team = legacyAssignStaff(
      freeStaffIds.map((staffIds, index) => ({ itemId: String(index), staffIds })),
      parallel,
    );
    if (team) starts.push({ minute, freeStaffIds });
  }
  return starts;
}

function legacyIntervals(
  services: readonly { durationMinutes: number; bufferMinutes: number }[],
  startAt: Date,
  mode: Mode,
  customEndAt: Date | null,
): { startAt: Date; endAt: Date }[] {
  const cursor = new Date(startAt);
  const totalDefaultMs = services.reduce(
    (sum, service) => sum + (service.durationMinutes + service.bufferMinutes) * 60_000,
    0,
  );
  return services.map((service, index) => {
    const defaultMs = (service.durationMinutes + service.bufferMinutes) * 60_000;
    let interval: { startAt: Date; endAt: Date };
    if (!customEndAt) {
      const itemStart = mode === 'PARALLEL' ? startAt : new Date(cursor);
      interval = { startAt: itemStart, endAt: new Date(itemStart.getTime() + defaultMs) };
    } else {
      if (customEndAt.getTime() <= startAt.getTime()) throw new Error('BOOKING_INVALID_INTERVAL');
      if (mode === 'PARALLEL') interval = { startAt, endAt: customEndAt };
      else {
        const totalActualMs = customEndAt.getTime() - startAt.getTime();
        const itemStart = new Date(cursor);
        const itemEnd =
          index === services.length - 1
            ? customEndAt
            : new Date(itemStart.getTime() + Math.round((totalActualMs * defaultMs) / totalDefaultMs));
        if (itemEnd.getTime() <= itemStart.getTime()) throw new Error('BOOKING_INVALID_INTERVAL');
        interval = { startAt: itemStart, endAt: itemEnd };
      }
    }
    if (mode === 'SEQUENTIAL') cursor.setTime(interval.endAt.getTime());
    return interval;
  });
}

// ---- The comparison ----

const engine = new SlotEngine();

function newIntervals(
  services: BookingLineSnapshot[],
  startAt: Date,
  customEndAt: Date | null,
): { startAt: Date; endAt: Date }[] {
  const scheduling = new BookingSchedulingService(null!, null!, null!, null!, null!);
  return scheduling['intervals'](services, startAt, customEndAt);
}

function outcome<T>(run: () => T): T | string {
  try {
    return run();
  } catch (error) {
    return (error as { errorCode?: string }).errorCode ?? (error as Error).message;
  }
}

describe('Stages are equivalent to the old execution modes (golden)', () => {
  const cases = Array.from({ length: CASES }, (_, seed) => makeCase(seed + 1));

  it('gives the same free starts and free staff', () => {
    let withStarts = 0;
    for (const { mode, items, services, candidatesByService, window } of cases) {
      for (const interval of [15, 30]) {
        const legacy = legacyStarts(
          window,
          items,
          mode === 'PARALLEL',
          candidatesByService,
          540,
          interval,
        );
        if (legacy.length > 0) withStarts += 1;
        expect(
          engine.starts(window, DATE, {
            items: items.map((item, index) => ({ ...item, stage: services[index].stage })),
            candidatesByService,
            earliestMinute: 540,
            interval,
          }),
        ).toEqual(legacy);
      }
    }
    // The cases cover both outcomes, not only empty days.
    expect(withStarts).toBeGreaterThan(CASES / 2);
    expect(withStarts).toBeLessThan(CASES * 2);
  });

  it('gives the same line intervals, with and without a custom end', () => {
    const startAt = new Date('2026-12-21T07:00:00.000Z');
    for (const { mode, services } of cases) {
      for (const endMinutes of [null, 1, 37, 95, 200]) {
        const customEndAt =
          endMinutes === null ? null : new Date(startAt.getTime() + endMinutes * 60_000);
        expect(outcome(() => newIntervals(services, startAt, customEndAt))).toEqual(
          outcome(() => legacyIntervals(services, startAt, mode, customEndAt)),
        );
      }
    }
  });

  it('gives the same manual slot check', async () => {
    const seen = new Set<boolean>();
    for (const { mode, items, services, candidatesByService, window } of cases) {
      const slotItems = items.map((item, index) => ({ ...item, stage: services[index].stage }));
      const service = new CalendarAvailabilityService(
        null!,
        null!,
        {
          resolve: () =>
            Promise.resolve({
              business: { timezone: 'UTC' },
              slotItems,
              candidatesByService,
              candidateStaff: [],
            }),
        } as never,
        { load: () => Promise.resolve(window) } as never,
        engine,
      );
      for (const time of ['09:00', '11:15', '14:30']) {
        const result = await service.checkManualSlot('location', {
          startAt: `${DATE}T${time}:00`,
        } as never);
        const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
        let cursor = start;
        const placed = items.map((item) => {
          const from = mode === 'PARALLEL' ? start : cursor;
          cursor = from + item.durationMinutes;
          return { from, to: from + item.durationMinutes, candidates: candidatesByService.get(item.serviceId) ?? [] };
        });
        const team = legacyAssignStaff(
          placed.map((item, index) => ({
            itemId: String(index),
            staffIds: item.candidates
              .filter((staff) => !engine.conflict(window, staff.id, DATE, item.from, item.to))
              .map((staff) => staff.id),
          })),
          mode === 'PARALLEL',
        );
        expect(result.available).toBe(team !== null);
        seen.add(result.available);
        expect(result.endAt).toBe(
          `${DATE}T${hhmm(Math.max(...placed.map((item) => item.to)))}:00`,
        );
      }
    }
    expect(seen).toEqual(new Set([true, false]));
  });
});
