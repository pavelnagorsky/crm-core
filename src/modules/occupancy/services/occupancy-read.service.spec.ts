import { LocationFeature } from '@prisma/client';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { OccupancyReadService } from './occupancy-read.service.js';

function setup(features: LocationFeature[] = [LocationFeature.PEOPLE]) {
  const calendar = { workingIntervals: vi.fn().mockResolvedValue(new Map()) };
  const bookings = {
    listLoad: vi.fn().mockResolvedValue([]),
    sessionSeats: vi.fn().mockResolvedValue(new Map()),
  };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    findFeatures: vi.fn().mockResolvedValue(new Map([['l1', features]])),
    getBookingSettings: vi.fn().mockResolvedValue({ slotIntervalMinutes: 15 }),
  };
  const calculator = { calculate: vi.fn().mockReturnValue({ byDay: {} }) };
  const staff = {
    groupOnlyStaffIds: vi.fn().mockResolvedValue(new Set()),
    idsInLocation: vi.fn(async (_id: string, scope: StaffScope) =>
      scope === StaffScope.RESOURCES ? ['r1'] : ['p1', 'p2'],
    ),
  };
  const groupSessions = { listScheduled: vi.fn().mockResolvedValue([]) };
  const service = new OccupancyReadService(
    calendar as never,
    bookings as never,
    locations as never,
    calculator as never,
    staff as never,
    groupSessions as never,
  );
  return { service, calendar, bookings, staff, groupSessions };
}

describe('OccupancyReadService scope', () => {
  it('people by default: resources add no capacity and no load', async () => {
    const { service, calendar, bookings, staff, groupSessions } = setup();
    await service.calculateRange('l1', '2026-12-01', '2026-12-07');
    expect(
      groupSessions.listScheduled.mock.calls[0][1].map(
        (stretch: { staffId: string }) => stretch.staffId,
      ),
    ).toEqual(['p1', 'p2']);
    expect(staff.idsInLocation).toHaveBeenCalledWith('l1', StaffScope.PEOPLE);
    expect(calendar.workingIntervals.mock.calls[0][3]).toEqual(['p1', 'p2']);
    expect(bookings.listLoad.mock.calls[0][1]).toEqual(['p1', 'p2']);
  });

  it('resources by default where people take no bookings', async () => {
    const { service, calendar, bookings } = setup([LocationFeature.RESOURCES]);
    await service.calculateRange('l1', '2026-12-01', '2026-12-07');
    expect(calendar.workingIntervals.mock.calls[0][3]).toEqual(['r1']);
    expect(bookings.listLoad.mock.calls[0][1]).toEqual(['r1']);
  });

  it('RESOURCES reads the cards of resources only', async () => {
    const { service, calendar, bookings } = setup();
    await service.calculateRange(
      'l1',
      '2026-12-01',
      '2026-12-07',
      undefined,
      StaffScope.RESOURCES,
    );
    expect(calendar.workingIntervals.mock.calls[0][3]).toEqual(['r1']);
    expect(bookings.listLoad.mock.calls[0][1]).toEqual(['r1']);
  });

  it('explicit staff ids are used as given', async () => {
    const { service, calendar, staff } = setup();
    await service.calculateRange('l1', '2026-12-01', '2026-12-07', ['r9']);
    expect(staff.idsInLocation).not.toHaveBeenCalled();
    expect(calendar.workingIntervals.mock.calls[0][3]).toEqual(['r9']);
  });

  it('PERFORMERS leaves the cards unfiltered', async () => {
    const { service, calendar, staff } = setup();
    await service.calculateRange(
      'l1',
      '2026-12-01',
      '2026-12-07',
      undefined,
      StaffScope.PERFORMERS,
    );
    expect(staff.idsInLocation).not.toHaveBeenCalled();
    expect(calendar.workingIntervals.mock.calls[0][3]).toBeUndefined();
  });

  it('calendarLoad passes the scope on', async () => {
    const { service, staff } = setup();
    await service
      .calendarLoad(
        'l1',
        '2026-12-01',
        '2026-12-01',
        undefined,
        new Date('2026-12-01T09:00:00Z'),
        false,
      )
      .catch(() => undefined);
    expect(staff.idsInLocation).toHaveBeenCalledWith('l1', StaffScope.PEOPLE);
  });
});
