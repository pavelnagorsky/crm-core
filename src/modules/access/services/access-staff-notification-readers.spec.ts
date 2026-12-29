import { BusinessRole } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { Claim } from '../enums/claim.enum.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { PermissionAccess } from '../enums/permission-access.enum.js';
import { AccessService } from './access.service.js';

describe('AccessService staff notification access', () => {
  const db = {
    location: { findFirst: vi.fn() },
    locationMembership: { findMany: vi.fn() },
    brandMembership: { findMany: vi.fn() },
    staff: { findFirst: vi.fn() },
  };
  const service = new AccessService(
    testDb(db),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const here = `${PermissionScope.LOCATION}:loc`;
  const other = `${PermissionScope.LOCATION}:other`;
  const elsewhere = `${PermissionScope.LOCATION}:far`;
  const shared = `${PermissionScope.SHARED}:brand`;
  type Grants = Partial<Record<Claim, PermissionAccess>>;
  const people: Record<
    string,
    {
      permissions: Record<string, Grants>;
      owner?: boolean;
      locations: { locationId: string; brandId: string }[];
    }
  > = {
    owner: {
      owner: true,
      permissions: {
        [here]: {
          [Claim.BOOKING]: PermissionAccess.READ_WRITE,
          [Claim.LOCATION_SETTINGS]: PermissionAccess.READ_WRITE,
          [Claim.INVENTORY]: PermissionAccess.READ,
          [Claim.STAFF]: PermissionAccess.READ_WRITE,
          [Claim.CALENDAR_BLOCKS]: PermissionAccess.WRITE,
          [Claim.ACCESS_STAFF]: PermissionAccess.READ_WRITE,
        },
        [other]: { [Claim.BOOKING]: PermissionAccess.READ_WRITE },
        // Loyalty is a claim of the brand shared by its locations, not of a location.
        [shared]: { [Claim.LOYALTY]: PermissionAccess.READ_WRITE },
      },
      locations: [
        { locationId: 'loc', brandId: 'brand' },
        { locationId: 'other', brandId: 'brand' },
      ],
    },
    manager: {
      permissions: { [here]: { [Claim.BOOKING]: PermissionAccess.READ } },
      locations: [{ locationId: 'loc', brandId: 'brand' }],
    },
    storekeeper: {
      permissions: { [here]: { [Claim.INVENTORY]: PermissionAccess.READ } },
      locations: [{ locationId: 'loc', brandId: 'brand' }],
    },
    revoked: {
      permissions: { [here]: {} },
      locations: [{ locationId: 'loc', brandId: 'brand' }],
    },
    'staff-own': {
      permissions: {
        [here]: { [Claim.BOOKING_OWN]: PermissionAccess.READ },
        [elsewhere]: { [Claim.BOOKING]: PermissionAccess.READ },
      },
      locations: [
        { locationId: 'loc', brandId: 'brand' },
        { locationId: 'far', brandId: 'other-brand' },
      ],
    },
    'staff-gone': { permissions: {}, locations: [] },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    db.location.findFirst.mockResolvedValue({ brandId: 'brand' });
    db.locationMembership.findMany.mockResolvedValue([
      { userId: 'manager' },
      { userId: 'storekeeper' },
      { userId: 'revoked' },
    ]);
    db.brandMembership.findMany.mockResolvedValue([
      { userId: 'owner' },
      { userId: 'manager' },
    ]);
    // Only the owner and the own-bookings staff member work as masters.
    db.staff.findFirst.mockImplementation(
      async ({ where }: { where: { userId: string } }) =>
        ['owner', 'staff-own'].includes(where.userId) ? { id: 'staff' } : null,
    );
    vi.spyOn(service, 'resolvePermissions').mockImplementation(
      async (userId) => {
        const person = people[userId];
        return {
          permissions: person.permissions,
          brandMemberships: person.owner
            ? [{ brandId: 'brand', role: BusinessRole.OWNER }]
            : [],
          locationMemberships: person.locations.map((row) => ({
            ...row,
            role: BusinessRole.STAFF,
            inherited: false,
          })),
        } as never;
      },
    );
  });

  const nothing = {
    bookings: null,
    manageBookings: false,
    manageBlocks: false,
    manageSettings: false,
    inventory: false,
    loyalty: false,
    staffSchedule: false,
    manageTeam: false,
    master: false,
    owner: false,
  };

  it('takes everyone with any access in the location, booking read or not', async () => {
    const readers = await service.staffNotificationReaders('loc', [
      'staff-own',
      'staff-gone',
      'manager',
    ]);
    expect(Object.fromEntries(readers)).toEqual({
      owner: {
        bookings: 'ALL',
        manageBookings: true,
        manageBlocks: true,
        manageSettings: true,
        inventory: true,
        loyalty: true,
        staffSchedule: true,
        manageTeam: true,
        master: true,
        owner: true,
        locationCount: 2,
      },
      manager: { ...nothing, bookings: 'ALL', locationCount: 1 },
      storekeeper: { ...nothing, inventory: true, locationCount: 1 },
      'staff-own': {
        ...nothing,
        bookings: 'OWN',
        master: true,
        locationCount: 2,
      },
    });
    expect(db.staff.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 'manager',
        locationId: { in: ['loc'] },
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    expect(db.brandMembership.findMany).toHaveBeenCalledWith({
      where: { brandId: 'brand', role: { not: BusinessRole.STAFF } },
      select: { userId: true },
    });
  });

  it('finds nobody in a deleted location', async () => {
    db.location.findFirst.mockResolvedValue(null);
    await expect(
      service.staffNotificationReaders('loc', ['staff-own']),
    ).resolves.toEqual(new Map());
  });

  it('brand access: flags of any location of the brand, only that brand', async () => {
    await expect(
      service.staffNotificationBrandAccess('owner', 'brand'),
    ).resolves.toMatchObject({ bookings: 'ALL', owner: true, loyalty: true });
    await expect(
      service.staffNotificationBrandAccess('staff-own', 'brand'),
    ).resolves.toMatchObject({ bookings: 'OWN', owner: false, master: true });
    await expect(
      service.staffNotificationBrandAccess('manager', 'brand'),
    ).resolves.toMatchObject({ bookings: 'ALL', master: false });
    await expect(
      service.staffNotificationBrandAccess('staff-gone', 'brand'),
    ).resolves.toBeNull();
  });

  it('brand readers are the owners and the named people with access in the brand', async () => {
    db.brandMembership.findMany.mockResolvedValue([
      { brandId: 'brand', userId: 'owner' },
    ]);
    const readers = await service.staffNotificationBrandReaders('brand', [
      'manager',
      'staff-gone',
    ]);
    expect([...readers.keys()]).toEqual(['owner', 'manager']);
  });
});
