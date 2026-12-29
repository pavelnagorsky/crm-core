import { Prisma } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { BookingsAggregatesService } from './bookings-aggregates.service.js';

describe('BookingsAggregatesService location scope', () => {
  const db = {
    $queryRaw: vi.fn(),
    booking: { groupBy: vi.fn().mockResolvedValue([]) },
  };
  const service = new BookingsAggregatesService(testDb(db));
  const range = {
    locationIds: ['location-1', 'location-2'],
    from: new Date('2026-10-01T00:00:00.000Z'),
    to: new Date('2026-10-02T00:00:00.000Z'),
    granularity: SeriesGranularity.DAY,
    timezone: 'UTC',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    db.$queryRaw.mockResolvedValue([]);
  });

  it.each(['snapshot', 'series'] as const)(
    '%s queries all selected locations together',
    async (operation) => {
      if (operation === 'snapshot') await service.snapshot(range);
      else await service.series(range, false);
      const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
      expect(query.sql).toContain('b."locationId" IN (?,?)');
      expect(query.values).toContain('location-1');
      expect(query.values).toContain('location-2');
      expect(query.values).not.toContain(undefined);
    },
  );

  it('preserves a mandatory location filter in Prisma queries', async () => {
    await service.countByChannel(range);
    expect(db.booking.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          locationId: { in: range.locationIds },
        }),
      }),
    );
  });

  it('counts channel bookings by location once each, across all dates, statuses and soft deletions', async () => {
    await service.countCreatedByChannelLocations(['page'], ['widget']);
    expect(db.booking.groupBy).toHaveBeenCalledWith({
      by: ['bookingPageId', 'bookingWidgetId', 'locationId'],
      where: {
        location: expect.any(Object),
        OR: [
          { bookingPageId: { in: ['page'] } },
          { bookingWidgetId: { in: ['widget'] } },
        ],
      },
      _count: { _all: true },
    });
  });

  it('skips empty channel selections', async () => {
    expect(await service.countCreatedByChannelLocations([], [])).toEqual([]);
    expect(db.booking.groupBy).not.toHaveBeenCalled();
  });

  it('never widens an empty selection to all bookings', async () => {
    await service.snapshot({ ...range, locationIds: [] });
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('WHERE FALSE');
    expect(query.sql).not.toContain('IN ()');
    await service.countByChannel({ ...range, locationIds: [] });
    expect(db.booking.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ locationId: { in: [] } }),
      }),
    );
  });
  it('staff performance counts completed visits of the asked members with repeat clients before the period', async () => {
    db.$queryRaw.mockResolvedValue([
      {
        staffId: 'staff-1',
        visits: 3n,
        clients: 2n,
        repeatClients: 1n,
        revenue: '120.50',
      },
    ]);
    const rows = await service.staffPerformance(range, ['staff-1']);
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('bi."staffId" IN (?)');
    expect(query.sql).toContain('pb."startAt" <');
    expect(query.sql).toContain('bi."staffKind" = ?::"StaffKind"');
    expect(query.values).toContain('PERSON');
    expect(query.values).toContain('COMPLETED');
    expect(query.values).toContain('staff-1');
    expect(rows).toEqual([
      {
        staffId: 'staff-1',
        visits: 3,
        clients: 2,
        repeatClients: 1,
        revenue: expect.anything(),
      },
    ]);
    expect(rows[0].revenue.toFixed(2)).toBe('120.50');
  });

  it('staff performance of no members reads nothing', async () => {
    expect(await service.staffPerformance(range, [])).toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
