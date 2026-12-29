import { BookingStatus, Prisma } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { BookingSummaryRequestDto } from '../../dto/booking-summary-request.dto.js';
import { BookingSummaryReadService } from './booking-summary-read.service.js';

function setup() {
  const aggregate = vi
    .fn()
    .mockResolvedValueOnce({ _sum: { customPrice: new Prisma.Decimal('10') } })
    .mockResolvedValueOnce({ _sum: { chargedPrice: new Prisma.Decimal('20') } })
    .mockResolvedValueOnce({ _sum: { customPrice: new Prisma.Decimal('4') } })
    .mockResolvedValueOnce({ _sum: { chargedPrice: new Prisma.Decimal('7') } });
  const db = {
    booking: {
      count: vi.fn().mockResolvedValue(5),
      groupBy: vi.fn().mockResolvedValue([
        { status: BookingStatus.CONFIRMED, _count: { _all: 2 } },
        { status: BookingStatus.COMPLETED, _count: { _all: 3 } },
      ]),
      findMany: vi.fn().mockResolvedValue([
        {
          startAt: new Date('2026-11-03T09:00:00.000Z'),
          status: BookingStatus.COMPLETED,
          items: [
            {
              customPrice: new Prisma.Decimal('4'),
              chargedPrice: new Prisma.Decimal('5'),
            },
          ],
        },
        {
          startAt: new Date('2026-11-03T10:00:00.000Z'),
          status: BookingStatus.NO_SHOW,
          items: [
            {
              customPrice: null,
              chargedPrice: new Prisma.Decimal('12'),
            },
          ],
        },
      ]),
      findFirst: vi.fn(),
    },
    bookingItem: { aggregate },
  };
  const occupancy = {
    calculateRange: vi.fn().mockResolvedValue({
      result: { summary: { pct: 64, capacityMinutes: 600 } },
    }),
  };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const service = new BookingSummaryReadService(
    testDb(db),
    locations as never,
    occupancy as never,
  );
  return { service, db, occupancy };
}

describe('BookingSummaryReadService', () => {
  it('counts statuses without the status filter and totals by all filters', async () => {
    const { service, db, occupancy } = setup();
    const dto = {
      status: BookingStatus.COMPLETED,
      startDateFrom: '2026-11-03',
      startDateTo: '2026-11-04',
      days: ['2026-11-03', '2026-11-04'],
    } as BookingSummaryRequestDto;

    const summary = await service.summary('location-1', dto);

    expect(summary).toMatchObject({
      count: 5,
      statusCounts: [
        { status: BookingStatus.CONFIRMED, count: 2 },
        { status: BookingStatus.COMPLETED, count: 3 },
      ],
      servicesTotal: new Prisma.Decimal('30'),
      completedTotal: new Prisma.Decimal('11'),
      loadPercent: 64,
      days: [
        {
          date: '2026-11-03',
          count: 2,
          servicesTotal: new Prisma.Decimal('4'),
        },
        {
          date: '2026-11-04',
          count: 0,
          servicesTotal: new Prisma.Decimal('0'),
        },
      ],
      nextDay: null,
    });
    expect(
      JSON.stringify(db.booking.groupBy.mock.calls[0][0].where),
    ).not.toContain('"status"');
    const countWhere = JSON.stringify(db.booking.count.mock.calls[0][0].where);
    expect(countWhere).toContain('"status":"COMPLETED"');
    expect(countWhere).toContain('"startAt"');
    const expectedWhere = JSON.stringify(
      db.bookingItem.aggregate.mock.calls[0][0].where,
    );
    expect(expectedWhere).toContain('"in":["PENDING","CONFIRMED","COMPLETED"]');
    expect(db.booking.findFirst).not.toHaveBeenCalled();
    expect(occupancy.calculateRange).toHaveBeenCalledWith(
      'location-1',
      '2026-11-03',
      '2026-11-04',
      undefined,
    );
  });

  it('limits a staff member to own visits, load included', async () => {
    const { service, db, occupancy } = setup();

    await service.summary(
      'location-1',
      {
        startDateFrom: '2026-11-03',
        startDateTo: '2026-11-03',
      } as BookingSummaryRequestDto,
      'staff-1',
    );

    for (const call of [
      db.booking.count.mock.calls[0][0],
      db.booking.groupBy.mock.calls[0][0],
    ])
      expect(JSON.stringify(call.where)).toContain('"staffId":"staff-1"');
    expect(occupancy.calculateRange).toHaveBeenCalledWith(
      'location-1',
      '2026-11-03',
      '2026-11-03',
      ['staff-1'],
    );
  });

  it('gives no load without a date range, over 62 days or without shifts', async () => {
    const { service, occupancy } = setup();
    expect(
      (await service.summary('location-1', {} as BookingSummaryRequestDto))
        .loadPercent,
    ).toBeNull();

    const long = setup();
    const summary = await long.service.summary('location-1', {
      startDateFrom: '2026-01-01',
      startDateTo: '2026-03-05',
    } as BookingSummaryRequestDto);
    expect(summary.loadPercent).toBeNull();
    expect(occupancy.calculateRange).not.toHaveBeenCalled();
    expect(long.occupancy.calculateRange).not.toHaveBeenCalled();

    const closed = setup();
    closed.occupancy.calculateRange.mockResolvedValue({
      result: { summary: { pct: 0, capacityMinutes: 0 } },
    });
    expect(
      (
        await closed.service.summary('location-1', {
          startDateFrom: '2026-11-03',
          startDateTo: '2026-11-03',
        } as BookingSummaryRequestDto)
      ).loadPercent,
    ).toBeNull();
  });

  it('finds the next local day after the range when the list is empty', async () => {
    const { service, db } = setup();
    db.booking.count.mockReset();
    db.booking.count.mockResolvedValueOnce(0).mockResolvedValueOnce(4);
    db.booking.findMany.mockResolvedValue([]);
    db.booking.findFirst.mockResolvedValue({
      startAt: new Date('2026-11-05T22:30:00.000Z'),
    });

    const summary = await service.summary('location-1', {
      status: BookingStatus.CONFIRMED,
      startDateFrom: '2026-11-03',
      startDateTo: '2026-11-04',
    } as BookingSummaryRequestDto);

    // 22:30 UTC is 01:30 of the next day in Minsk.
    expect(summary.nextDay).toEqual({ date: '2026-11-06', count: 4 });
    const where = db.booking.findFirst.mock.calls[0][0].where;
    const text = JSON.stringify(where);
    expect(text).toContain('"status":"CONFIRMED"');
    // The original range is dropped, the search starts at 2026-11-05 00:00 in Minsk.
    expect(text).toContain('"gte":"2026-11-04T21:00:00.000Z"');
    expect(text).not.toContain('2026-11-02T21:00:00.000Z');
  });
});
