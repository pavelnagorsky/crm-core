import { Prisma } from '@prisma/client';
import { WorkingIntervals } from '../../calendar/interfaces/working-intervals.interface.js';
import { BookingLoadInterval } from '../../bookings/interfaces/booking-load-interval.interface.js';
import { GroupLoad } from '../interfaces/group-load.interface.js';
import { OccupancyCalculator } from './occupancy.calculator.js';

function booking(
  id: string,
  staffId: string,
  startAt: string,
  endAt: string,
): BookingLoadInterval {
  return {
    id,
    bookingId: id,
    staffId,
    startAt: new Date(startAt),
    endAt: new Date(endAt),
    serviceAmount: new Prisma.Decimal('30.00'),
    groupSessionId: null,
  };
}

const NO_GROUPS: GroupLoad = { sessions: [], groupOnlyStaffIds: new Set() };
const DAY = '2026-12-17';

function session(
  staffId: string,
  start: string,
  end: string,
  seatsTaken: number,
  seats: number,
) {
  return {
    staffId,
    startAt: new Date(`${DAY}T${start}:00.000Z`),
    endAt: new Date(`${DAY}T${end}:00.000Z`),
    seats,
    seatsTaken,
  };
}

function shift(staffId: string, start: number, end: number): WorkingIntervals {
  return new Map([
    [staffId, new Map([[DAY, [{ start: start * 60, end: end * 60 }]]])],
  ]);
}

describe('OccupancyCalculator', () => {
  const calculator = new OccupancyCalculator();

  it('counts only booking time that intersects working intervals', () => {
    const working: WorkingIntervals = new Map([
      [
        'staff-1',
        new Map([
          [
            '2026-09-01',
            [
              { start: 9 * 60, end: 10 * 60 },
              { start: 10 * 60 + 30, end: 12 * 60 },
            ],
          ],
        ]),
      ],
    ]);
    const bookings = [
      booking(
        'before-shift',
        'staff-1',
        '2026-09-01T08:30:00.000Z',
        '2026-09-01T09:30:00.000Z',
      ),
      booking(
        'during-break',
        'staff-1',
        '2026-09-01T10:00:00.000Z',
        '2026-09-01T11:00:00.000Z',
      ),
      booking(
        'after-shift',
        'staff-1',
        '2026-09-01T11:30:00.000Z',
        '2026-09-01T13:00:00.000Z',
      ),
    ];

    const result = calculator.calculate(
      working,
      bookings,
      NO_GROUPS,
      '2026-09-01',
      '2026-09-01',
      'UTC',
    );

    expect(result.byDay['2026-09-01']).toMatchObject({
      capacityMinutes: 150,
      bookedMinutes: 90,
      bookingCount: 3,
      servicesTotal: 90,
      pct: 60,
      closed: false,
    });
    expect(result.staffDays['staff-1']['2026-09-01'].freeIntervals).toEqual([
      { start: 9 * 60 + 30, end: 10 * 60 },
      { start: 11 * 60, end: 11 * 60 + 30 },
    ]);
  });

  it('creates Monday-first weekday/hour buckets and retains partial weeks', () => {
    const working: WorkingIntervals = new Map([
      [
        'staff-1',
        new Map([
          ['2026-09-01', [{ start: 9 * 60, end: 10 * 60 }]],
          ['2026-09-03', [{ start: 9 * 60, end: 10 * 60 }]],
        ]),
      ],
    ]);
    const bookings = [
      booking(
        'visit',
        'staff-1',
        '2026-09-03T09:15:00.000Z',
        '2026-09-03T09:45:00.000Z',
      ),
    ];

    const result = calculator.calculate(
      working,
      bookings,
      NO_GROUPS,
      '2026-09-01',
      '2026-09-03',
      'UTC',
    );

    expect(result.byWeek['2026-08-31']).toMatchObject({
      capacityMinutes: 120,
      bookedMinutes: 30,
    });
    expect(result.byHourOfWeek['2-9']).toMatchObject({
      capacityMinutes: 60,
      bookedMinutes: 0,
    });
    expect(result.byHourOfWeek['4-9']).toMatchObject({
      capacityMinutes: 60,
      bookedMinutes: 30,
    });
    expect(result.byHour['2026-09-03-9'].bookedMinutes).toBe(30);
  });

  describe('group sessions', () => {
    const load = (
      working: WorkingIntervals,
      sessions: ReturnType<typeof session>[],
      groupOnly: string[] = [],
      bookings: BookingLoadInterval[] = [],
    ) =>
      calculator.calculate(
        working,
        bookings,
        { sessions, groupOnlyStaffIds: new Set(groupOnly) },
        DAY,
        DAY,
        'UTC',
      );

    it('a club of classes is loaded by seats, however long each class lasts: 41 of 66 is 62%', () => {
      const result = load(
        shift('anna', 9, 21),
        [
          session('anna', '09:00', '10:00', 12, 12),
          session('anna', '19:00', '20:30', 8, 12),
          session('boris', '10:00', '10:45', 9, 14),
          session('boris', '18:00', '19:00', 7, 14),
          session('carl', '12:00', '13:00', 5, 14),
        ],
        ['anna', 'boris', 'carl'],
      );
      const day = result.byDay[DAY];
      expect(Math.round(day.pct)).toBe(62);
      expect(day).toMatchObject({ sessionCount: 5, seats: 66, seatsTaken: 41 });
      expect(result.summary.pct).toBe(day.pct);
      const anna = result.staffDays['anna'][DAY];
      expect(Math.round(anna.pct)).toBe(83);
      expect(anna).toMatchObject({
        sessionCount: 2,
        seats: 24,
        seatsTaken: 20,
        sessionMinutes: 150,
        capacityMinutes: 150,
      });
      expect(result.byHour[`${DAY}-19`].pct).toBeCloseTo((8 / 12) * 100);
    });

    it('a trainer with visits too: the class takes its part of the shift by seats, the rest by time', () => {
      const result = load(
        shift('anna', 9, 13),
        [session('anna', '10:00', '11:00', 6, 12)],
        [],
        [
          booking(
            'visit',
            'anna',
            `${DAY}T12:00:00.000Z`,
            `${DAY}T13:00:00.000Z`,
          ),
        ],
      );
      const day = result.staffDays['anna'][DAY];
      // 4 hours of capacity: an hour of visits and half an hour of seats.
      expect(day).toMatchObject({ capacityMinutes: 240, bookedMinutes: 90 });
      expect(day.pct).toBe(37.5);
      expect(day.freeIntervals).toEqual([
        { start: 540, end: 600 },
        { start: 660, end: 720 },
      ]);
    });

    it('participants bring visits and money, not time', () => {
      const line = {
        ...booking(
          'seat',
          'anna',
          `${DAY}T10:00:00.000Z`,
          `${DAY}T11:00:00.000Z`,
        ),
        groupSessionId: 'session',
      };
      const day = load(
        shift('anna', 9, 11),
        [session('anna', '10:00', '11:00', 0, 10)],
        [],
        [line, { ...line, bookingId: 'other' }],
      ).byDay[DAY];
      expect(day).toMatchObject({
        bookingCount: 2,
        servicesTotal: 60,
        capacityMinutes: 120,
        bookedMinutes: 0,
      });
    });

    it('a class outside the shift is working time; over the limit it is just full', () => {
      const day = load(shift('anna', 9, 10), [
        session('anna', '19:00', '20:00', 13, 12),
      ]).byDay[DAY];
      expect(day).toMatchObject({
        capacityMinutes: 120,
        bookedMinutes: 60,
        seatsTaken: 13,
        pct: 50,
      });
    });

    it('a shift of a trainer who only leads classes is no capacity on a day without them', () => {
      const result = load(shift('anna', 9, 21), [], ['anna']);
      expect(result.byDay[DAY]).toMatchObject({ capacityMinutes: 0, pct: 0 });
    });
  });
});
