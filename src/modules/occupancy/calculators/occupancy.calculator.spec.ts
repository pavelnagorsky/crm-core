import { Prisma } from '@prisma/client';
import { WorkingIntervals } from '../../calendar/interfaces/working-intervals.interface.js';
import { BookingLoadInterval } from '../../bookings/interfaces/booking-load-interval.interface.js';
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
  };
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
});
