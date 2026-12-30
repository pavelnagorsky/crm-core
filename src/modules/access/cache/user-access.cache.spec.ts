import { BusinessRole, UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { cacheKey } from '../../../shared/cache/cache-key.js';
import { PermissionCalculator } from '../calculators/permission.calculator.js';
import { PERMISSIONS_VERSION } from '../constants/permissions-version.js';
import { UserAccess } from '../interfaces/user-access.interface.js';
import { USER_ACCESS_CACHE } from './user-access.cache.js';

function ownerOfLocations(count: number): UserAccess {
  const locations = Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    brandId: 'brand-1',
  }));
  const brandMemberships = [{ brandId: 'brand-1', role: BusinessRole.OWNER }];
  const locationMemberships = locations.map((location) => ({
    locationId: location.id,
    brandId: location.brandId,
    role: BusinessRole.OWNER,
    inherited: true,
  }));
  return {
    role: UserRole.USER,
    sessionsRevokedAt: null,
    signedOutAt: null,
    brandMemberships,
    locationMemberships,
    permissions: new PermissionCalculator().claims(
      brandMemberships,
      [],
      locations,
      [],
      [],
      UserRole.USER,
    ),
  };
}

describe('USER_ACCESS_CACHE', () => {
  it('keys the entry by user and permission format, so a format change never reads old entries', () => {
    expect(
      cacheKey(
        USER_ACCESS_CACHE.namespace,
        USER_ACCESS_CACHE.identity({ userId: 'user-1' }),
      ),
    ).toContain(String(PERMISSIONS_VERSION));
  });

  it('depends on the user, every brand and every location of the access', () => {
    const value = ownerOfLocations(3);
    const dependencies = USER_ACCESS_CACHE.dependencies(
      { userId: 'user-1' },
      value,
    );

    expect(dependencies).toEqual(
      expect.arrayContaining([
        CacheDependency.userAccess('user-1'),
        CacheDependency.brandAccess('brand-1'),
        CacheDependency.brandLifecycle('brand-1'),
        ...value.locationMemberships.map((row) =>
          CacheDependency.locationLifecycle(row.locationId),
        ),
      ]),
    );
    expect(new Set(dependencies).size).toBe(dependencies.length);
  });

  it('depends only on the user when the user does not exist', () => {
    expect(USER_ACCESS_CACHE.dependencies({ userId: 'user-1' }, null)).toEqual([
      CacheDependency.userAccess('user-1'),
    ]);
  });
});
