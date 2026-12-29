import { StaffKind, StaffStatus } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { LocationHours } from '../../location/hours/interfaces/location-hours.interface.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { StaffScheduleService } from './staff-schedule.service.js';

describe('StaffScheduleService', () => {
  const row = (date: string, staffId = 'anna') => ({
    staffId,
    date: new Date(date),
    startMinute: 540,
    endMinute: 1080,
  });
  const work = (date: string, staffId = 'anna', startMinute = 540, endMinute = 1080) => ({
    staffId,
    date,
    startMinute,
    endMinute,
  });
  const settings = {
    brandId: 'brand',
    timezone: 'Europe/Minsk',
    advanceBookingWindowDays: 3,
  };
  let hours: LocationHours;
  let cache: AppCacheService;
  const shiftFind = vi.fn();
  const staffFind = vi.fn();
  const directory = vi.fn();
  let service: StaffScheduleService;
  const build = () =>
    new StaffScheduleService(
      testDb({
        staffShift: { findMany: shiftFind },
        staff: { findMany: staffFind },
      }),
      cache,
      { getBookingSettings: async () => settings } as never,
      Object.assign(
        new LocationHoursService(testDb(), {} as never, {} as never),
        {
          read: async () => hours,
        },
      ),
      { listActiveWithServices: directory } as never,
    );
  const readDay = (locationId: string, staffId: string, date: string) =>
    service.effectiveShifts(locationId, date, date, {
      staffIds: [staffId],
      cached: true,
    });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-27T12:00:00Z'));
    hours = { week: [], overrides: [] };
    shiftFind
      .mockReset()
      .mockResolvedValue([row('2026-10-27'), row('2026-10-28', 'boris')]);
    staffFind.mockReset().mockResolvedValue([
      { id: 'anna', kind: StaffKind.PERSON, status: StaffStatus.ACTIVE },
      { id: 'boris', kind: StaffKind.PERSON, status: StaffStatus.ACTIVE },
    ]);
    directory.mockReset().mockResolvedValue([
      { id: 'anna', kind: StaffKind.PERSON },
      { id: 'boris', kind: StaffKind.PERSON },
      { id: 'table', kind: StaffKind.RESOURCE },
    ]);
    cache = createTestCache();
    service = build();
  });
  afterEach(async () => {
    await cache.onModuleDestroy();
    vi.useRealTimers();
  });

  it('reuses one snapshot for different dates and performers', async () => {
    expect(await readDay('location', 'anna', '2026-10-27')).toEqual([work('2026-10-27')]);
    expect(await readDay('location', 'boris', '2026-10-28')).toEqual([
      work('2026-10-28', 'boris'),
    ]);
    expect(shiftFind).toHaveBeenCalledTimes(1);
    expect(staffFind).not.toHaveBeenCalled();
  });

  it('gives a cached resource the location hours by its current kind', async () => {
    hours = { week: [{ weekday: 2, openMinute: 720, closeMinute: 1440 }], overrides: [] };
    // 27 October 2026 is a Tuesday.
    expect(await readDay('location', 'table', '2026-10-27')).toEqual([
      work('2026-10-27', 'table', 720, 1440),
    ]);
  });

  it('reads only the requested range and staff when the cache is disabled', async () => {
    await cache.onModuleDestroy();
    cache = createTestCache(false);
    service = build();
    await readDay('location', 'anna', '2026-10-27');
    expect(shiftFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          staffId: { in: ['anna'] },
          date: { gte: new Date('2026-10-27'), lte: new Date('2026-10-27') },
        }),
      }),
    );
    expect(staffFind).toHaveBeenCalledTimes(1);
  });

  it('reads outside the window from the database without adding keys', async () => {
    await readDay('location', 'anna', '2026-10-28');
    shiftFind.mockResolvedValueOnce([row('2026-12-01')]);
    expect(await readDay('location', 'anna', '2026-12-01')).toEqual([work('2026-12-01')]);
    expect(await readDay('location', 'anna', '2026-10-27')).toEqual([work('2026-10-27')]);
    expect(shiftFind).toHaveBeenCalledTimes(2);
  });

  it('moves the window at local midnight even while the TTL is valid', async () => {
    vi.setSystemTime(new Date('2026-10-27T20:59:00Z'));
    await readDay('location', 'anna', '2026-10-28');
    vi.setSystemTime(new Date('2026-10-27T21:01:00Z'));
    await readDay('location', 'anna', '2026-10-28');
    expect(shiftFind).toHaveBeenCalledTimes(2);
    expect(shiftFind).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          date: { gte: new Date('2026-10-28'), lte: new Date('2026-10-30') },
        }),
      }),
    );
  });

  it('reloads a replaced schedule without touching another location', async () => {
    await readDay('a', 'anna', '2026-10-27');
    await readDay('b', 'anna', '2026-10-27');
    await cache.invalidate(CacheDependency.staffSchedule('a'));
    shiftFind.mockResolvedValue([]);
    expect(await readDay('a', 'anna', '2026-10-27')).toEqual([]);
    expect(await readDay('b', 'anna', '2026-10-27')).toHaveLength(1);
    expect(shiftFind).toHaveBeenCalledTimes(3);
  });

  it('reads fresh inside a transaction, never from the cache', async () => {
    const tx = { staffShift: { findMany: vi.fn().mockResolvedValue([]) }, staff: { findMany: vi.fn().mockResolvedValue([]) } };
    await inTransaction(tx, () =>
      service.effectiveShifts('location', '2026-10-27', '2026-10-27', {
        staffIds: ['anna'],
        cached: true,
      }),
    );
    expect(tx.staffShift.findMany).toHaveBeenCalledTimes(1);
    expect(shiftFind).not.toHaveBeenCalled();
  });

  it('gives an archived performer no working time on the fresh and the cached path alike', async () => {
    staffFind.mockResolvedValue([
      { id: 'anna', kind: StaffKind.PERSON, status: StaffStatus.INACTIVE },
    ]);
    // Archiving drops the performer from the directory the cached path reads.
    directory.mockResolvedValue([{ id: 'boris', kind: StaffKind.PERSON }]);
    const fresh = await service.effectiveShifts('location', '2026-10-27', '2026-10-27', {
      staffIds: ['anna'],
    });
    expect(fresh).toEqual([]);
    expect(await readDay('location', 'anna', '2026-10-27')).toEqual(fresh);
  });

  it('previews draft hours on the stored shifts', async () => {
    staffFind.mockResolvedValue([
      { id: 'anna', kind: StaffKind.PERSON, status: StaffStatus.ACTIVE },
      { id: 'table', kind: StaffKind.RESOURCE, status: StaffStatus.ACTIVE },
    ]);
    shiftFind.mockResolvedValue([row('2026-10-27')]);
    const draft: LocationHours = {
      week: [{ weekday: 2, openMinute: 600, closeMinute: 1200 }],
      overrides: [],
    };
    expect(
      await service.previewWorkShifts('location', draft, '2026-10-27', '2026-10-27'),
    ).toEqual([work('2026-10-27'), work('2026-10-27', 'table', 600, 1200)]);
  });
});
