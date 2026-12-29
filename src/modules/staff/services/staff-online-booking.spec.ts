import { StaffKind, StaffStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { StaffService } from './staff.service.js';
import { StaffSeatsService } from './staff-seats.service.js';

function setup() {
  const staffFindMany = vi.fn();
  const shiftFindMany = vi.fn();
  const getBookingSettings = vi
    .fn()
    .mockResolvedValue({ brandId: 'brand-1', timezone: 'Europe/Minsk' });
  const getOrLoad = vi.fn();
  const service = new StaffService(
    testDb({
      staff: { findMany: staffFindMany },
      staffShift: { findMany: shiftFindMany },
    }),
    {} as never,
    { getBookingSettings } as never,
    {} as never,
    {} as never,
    { getOrLoad } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );
  return { service, staffFindMany, shiftFindMany, getOrLoad };
}

const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('StaffService online booking', () => {
  it('lists only masters shown online; a cached entry without the flag counts as shown', async () => {
    const { service, getOrLoad } = setup();
    getOrLoad.mockResolvedValue([
      { id: 'shown', onlineBooking: true },
      { id: 'hidden', onlineBooking: false },
      { id: 'cached-before-the-flag' },
    ]);
    expect(
      (await service.listOnlineWithServices('loc-1')).map((m) => m.id),
    ).toEqual(['shown', 'cached-before-the-flag']);
    expect(
      (await service.listActiveWithServices('loc-1')).map((m) => m.id),
    ).toEqual(['shown', 'hidden', 'cached-before-the-flag']);
  });

  it('adds the flag to the booking directory select', async () => {
    const { service, staffFindMany, getOrLoad } = setup();
    getOrLoad.mockImplementation((_cache, _ctx, load) => load());
    staffFindMany.mockResolvedValue([]);
    await service.listActiveWithServices('loc-1');
    expect(staffFindMany.mock.calls[0][0].select).toMatchObject({
      onlineBooking: true,
    });
  });

  it('filters public candidates in the database for the "any master" assignment', async () => {
    const { service, staffFindMany } = setup();
    staffFindMany.mockResolvedValue([]);
    await service.resolveStaffForService('loc-1', 'cut', undefined, true);
    expect(staffFindMany.mock.calls[0][0].where).toMatchObject({
      onlineBooking: true,
    });
    await service.resolveStaffForService('loc-1', 'cut');
    expect(staffFindMany.mock.calls[1][0].where).not.toHaveProperty(
      'onlineBooking',
    );
  });
});

describe('StaffService.listScheduleFlags', () => {
  // 2026-12-09 is a Wednesday, the week is 7-13 December.
  const now = new Date('2026-12-09T08:00:00Z');
  const members = [
    { id: 'a', status: StaffStatus.ACTIVE, kind: StaffKind.PERSON },
    { id: 'b', status: StaffStatus.ACTIVE, kind: StaffKind.PERSON },
    { id: 'c', status: StaffStatus.ACTIVE, kind: StaffKind.PERSON },
    { id: 'off', status: StaffStatus.INACTIVE, kind: StaffKind.PERSON },
    { id: 'table', status: StaffStatus.ACTIVE, kind: StaffKind.RESOURCE },
  ];

  it('flags no shifts this week and a schedule that ends within 7 days, with one shift query', async () => {
    const { service, shiftFindMany } = setup();
    shiftFindMany.mockResolvedValue([
      // a: works this week, schedule goes on next week
      { staffId: 'a', date: day('2026-12-10') },
      { staffId: 'a', date: day('2026-12-18') },
      // b: last shift on 14 December, nothing after
      { staffId: 'b', date: day('2026-12-11') },
      { staffId: 'b', date: day('2026-12-14') },
    ]);
    const flags = await service.listScheduleFlags('loc-1', members, now);

    expect(shiftFindMany).toHaveBeenCalledTimes(1);
    expect(shiftFindMany.mock.calls[0][0].where).toMatchObject({
      staffId: { in: ['a', 'b', 'c'] },
      date: { gte: day('2026-12-07'), lte: day('2026-12-21') },
    });
    expect(flags.get('a')).toEqual({
      noShiftsThisWeek: false,
      scheduleEndsOn: null,
    });
    expect(flags.get('b')).toEqual({
      noShiftsThisWeek: false,
      scheduleEndsOn: '2026-12-14',
    });
    expect(flags.get('c')).toEqual({
      noShiftsThisWeek: true,
      scheduleEndsOn: null,
    });
    expect(flags.get('off')).toEqual({
      noShiftsThisWeek: false,
      scheduleEndsOn: null,
    });
    // A resource is not asked about and gets no warning.
    expect(flags.get('table')).toEqual({
      noShiftsThisWeek: false,
      scheduleEndsOn: null,
    });
  });

  it('counts the week by the location day, not by UTC', async () => {
    const { service, shiftFindMany } = setup();
    shiftFindMany.mockResolvedValue([]);
    // Sunday 21:30 UTC is already Monday 00:30 in Minsk: a new week.
    await service.listScheduleFlags(
      'loc-1',
      members,
      new Date('2026-12-13T21:30:00Z'),
    );
    expect(shiftFindMany.mock.calls[0][0].where.date.gte).toEqual(
      day('2026-12-14'),
    );
  });

  it('asks nothing when no member is active', async () => {
    const { service, shiftFindMany } = setup();
    const flags = await service.listScheduleFlags(
      'loc-1',
      [{ id: 'off', status: StaffStatus.INACTIVE, kind: StaffKind.PERSON }],
      now,
    );
    expect(shiftFindMany).not.toHaveBeenCalled();
    expect(flags.get('off')).toEqual({
      noShiftsThisWeek: false,
      scheduleEndsOn: null,
    });
  });
});
