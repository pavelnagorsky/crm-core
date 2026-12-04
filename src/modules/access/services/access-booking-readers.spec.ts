import { BusinessRole } from '@prisma/client';
import { Claim } from '../enums/claim.enum.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { PermissionAccess } from '../enums/permission-access.enum.js';
import { AccessService } from './access.service.js';

describe('AccessService.bookingReaders', () => {
  const db = {
    location: { findFirst: vi.fn() },
    locationMembership: { findMany: vi.fn() },
    brandMembership: { findMany: vi.fn() },
  };
  const service = new AccessService(
    db as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const here = `${PermissionScope.LOCATION}:loc`;
  const other = `${PermissionScope.LOCATION}:other`;
  const permissions: Record<
    string,
    Record<string, Partial<Record<Claim, PermissionAccess>>>
  > = {
    owner: {
      [here]: {
        [Claim.BOOKING]: PermissionAccess.READ_WRITE,
        [Claim.LOCATION_SETTINGS]: PermissionAccess.READ_WRITE,
        [Claim.INVENTORY]: PermissionAccess.READ,
      },
      [other]: { [Claim.BOOKING]: PermissionAccess.READ_WRITE },
    },
    manager: { [here]: { [Claim.BOOKING]: PermissionAccess.READ } },
    revoked: { [here]: {} },
    'staff-own': { [here]: { [Claim.BOOKING_OWN]: PermissionAccess.READ } },
    'staff-gone': {},
  };

  beforeEach(() => {
    vi.resetAllMocks();
    db.location.findFirst.mockResolvedValue({ brandId: 'brand' });
    db.locationMembership.findMany.mockResolvedValue([
      { userId: 'manager' },
      { userId: 'revoked' },
    ]);
    db.brandMembership.findMany.mockResolvedValue([
      { userId: 'owner' },
      { userId: 'manager' },
    ]);
    vi.spyOn(service, 'resolvePermissions').mockImplementation(
      async (userId) => ({ permissions: permissions[userId] }) as never,
    );
  });

  it('takes members of the location and the brand plus the staff accounts who still see bookings', async () => {
    const readers = await service.bookingReaders('loc', [
      'staff-own',
      'staff-gone',
      'manager',
    ]);
    expect(Object.fromEntries(readers)).toEqual({
      owner: {
        all: true,
        manageSettings: true,
        inventory: true,
        locationCount: 2,
      },
      manager: {
        all: true,
        manageSettings: false,
        inventory: false,
        locationCount: 1,
      },
      'staff-own': {
        all: false,
        manageSettings: false,
        inventory: false,
        locationCount: 1,
      },
    });
    expect(db.brandMembership.findMany).toHaveBeenCalledWith({
      where: { brandId: 'brand', role: { not: BusinessRole.STAFF } },
      select: { userId: true },
    });
  });

  it('finds nobody in a deleted location', async () => {
    db.location.findFirst.mockResolvedValue(null);
    await expect(service.bookingReaders('loc', ['staff-own'])).resolves.toEqual(
      new Map(),
    );
  });
});
