import { Prisma, StaffKind } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { ClientBookingStatsService } from './client-booking-stats.service.js';

describe('ClientBookingStatsService people-only reads', () => {
  const db = {
    booking: { aggregate: vi.fn(), findFirst: vi.fn() },
    bookingItem: { findFirst: vi.fn() },
    $queryRaw: vi.fn(),
  };
  const locations = { getLocale: vi.fn() };
  const service = new ClientBookingStatsService(testDb(db), locations as never);

  beforeEach(() => {
    vi.clearAllMocks();
    locations.getLocale.mockResolvedValue({ timezone: 'UTC' });
  });

  it('takes the last master from the last completed person line, not from line 0 of the last visit', async () => {
    db.booking.aggregate.mockResolvedValue({
      _count: { _all: 2 },
      _min: { startAt: new Date('2026-01-01') },
      _max: { startAt: new Date('2026-02-01') },
    });
    db.booking.findFirst
      .mockResolvedValueOnce({ startAt: new Date('2026-02-01'), locationId: 'l1' })
      .mockResolvedValueOnce(null);
    db.bookingItem.findFirst.mockResolvedValue({ staffId: 'anna', staffName: 'Анна' });
    db.$queryRaw.mockResolvedValue([]);

    const snapshot = await service.activitySnapshot('c1', new Date('2026-03-01'));

    expect(snapshot.lastStaffId).toBe('anna');
    expect(snapshot.lastStaffName).toBe('Анна');
    const query = db.bookingItem.findFirst.mock.calls[0][0];
    expect(query.where.staffKind).toBe(StaffKind.PERSON);
    expect(query.where.booking).toMatchObject({ clientId: 'c1', status: 'COMPLETED', deletedAt: null });
  });

  it('has no last master when the client was only served by resources', async () => {
    db.booking.aggregate.mockResolvedValue({
      _count: { _all: 1 },
      _min: { startAt: new Date('2026-02-01') },
      _max: { startAt: new Date('2026-02-01') },
    });
    db.booking.findFirst
      .mockResolvedValueOnce({ startAt: new Date('2026-02-01'), locationId: 'l1' })
      .mockResolvedValueOnce(null);
    db.bookingItem.findFirst.mockResolvedValue(null);
    db.$queryRaw.mockResolvedValue([]);

    const snapshot = await service.activitySnapshot('c1', new Date('2026-03-01'));

    expect(snapshot.lastStaffId).toBeNull();
    expect(snapshot.lastStaffName).toBeNull();
  });

  it('reads the favourite master among person lines', async () => {
    db.booking.aggregate.mockResolvedValue({ _count: { _all: 0 }, _min: {}, _max: {} });
    db.booking.findFirst.mockResolvedValue(null);
    db.bookingItem.findFirst.mockResolvedValue(null);
    db.$queryRaw.mockResolvedValue([{ staffId: 'anna' }]);

    const snapshot = await service.activitySnapshot('c1', new Date('2026-03-01'));

    expect(snapshot.favouriteStaffId).toBe('anna');
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('bi."staffKind" = ?::"StaffKind"');
    expect(query.values).toContain('PERSON');
  });

  it('serves the «Обслуживал» filter and the masters of the card with person lines only', async () => {
    const served = service.clientIdsServedBySql(['anna']);
    expect(served.sql).toContain('bi."staffKind" = ?::"StaffKind"');
    expect(served.values).toContain('PERSON');

    db.$queryRaw.mockResolvedValue([]);
    await service.topStaff('c1');
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).toContain('bi."staffKind" = ?::"StaffKind"');
    expect(query.values).toContain('PERSON');
  });

  it('keeps resources in the top of services', async () => {
    db.$queryRaw.mockResolvedValue([]);
    await service.topServices('c1');
    const query = db.$queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(query.sql).not.toContain('"staffKind"');
  });
});
