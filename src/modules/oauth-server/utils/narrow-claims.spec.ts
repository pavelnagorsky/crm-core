import { AiAccessLevel, BusinessRole, UserRole } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { Read, Write } from '../../access/utils/permission.js';
import { authorizeTestToken } from '../../auth/testing/factories/token-payload.factory.js';
import { narrowClaims } from './narrow-claims.js';

const owner = authorizeTestToken({
  sub: 'user-1',
  role: UserRole.USER,
  brandMemberships: [{ brandId: 'brand-1', role: BusinessRole.OWNER }],
  locationMemberships: [
    {
      locationId: 'loc-1',
      brandId: 'brand-1',
      role: BusinessRole.OWNER,
      inherited: true,
    },
    {
      locationId: 'loc-2',
      brandId: 'brand-1',
      role: BusinessRole.OWNER,
      inherited: true,
    },
    { locationId: 'loc-9', brandId: 'brand-2', role: BusinessRole.MANAGER },
  ],
});

describe('narrowClaims', () => {
  it('keeps only the chosen locations, the brand and its shared claims', () => {
    const token = narrowClaims(owner, {
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      level: AiAccessLevel.WRITE,
    });
    expect(Object.keys(token.permissions ?? {}).sort()).toEqual([
      'B:brand-1',
      'G:brand-1',
      'L:loc-1',
    ]);
    expect(token.locationMemberships.map((row) => row.locationId)).toEqual([
      'loc-1',
    ]);
    expect(token.brandMemberships).toEqual([
      { brandId: 'brand-1', role: BusinessRole.OWNER },
    ]);
    expect(
      hasRequiredPermissions(token, [Read(Claim.BOOKING)], {
        locationId: 'loc-2',
      }),
    ).toBe(false);
  });

  it('keeps brand-level claims with a part of the locations', () => {
    const token = narrowClaims(owner, {
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      level: AiAccessLevel.READ,
    });
    expect(
      hasRequiredPermissions(token, [Read(Claim.ANALYTICS_BRAND)], {
        brandId: 'brand-1',
      }),
    ).toBe(true);
  });

  it('leaves only reading for READ', () => {
    const token = narrowClaims(owner, {
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      level: AiAccessLevel.READ,
    });
    const grants = Object.values(token.permissions ?? {}).flatMap((row) =>
      Object.values(row as Record<string, PermissionAccess>),
    );
    expect(new Set(grants)).toEqual(new Set([PermissionAccess.READ]));
    expect(
      hasRequiredPermissions(token, [Write(Claim.BOOKING)], {
        locationId: 'loc-1',
      }),
    ).toBe(false);
    expect(
      hasRequiredPermissions(token, [Read(Claim.BOOKING)], {
        locationId: 'loc-1',
      }),
    ).toBe(true);
  });

  it('drops the platform admin claim and role', () => {
    const admin = {
      ...owner,
      role: UserRole.ADMIN,
      permissions: { ...owner.permissions, '*': ['*'] },
    } as typeof owner;
    const token = narrowClaims(admin, {
      brandId: 'brand-1',
      locationIds: ['loc-1'],
      level: AiAccessLevel.WRITE,
    });
    expect(token.role).toBe(UserRole.USER);
    expect(token.permissions?.['*']).toBeUndefined();
    expect(
      hasRequiredPermissions(token, [Write(Claim.ORDER)], {
        locationId: 'loc-9',
      }),
    ).toBe(false);
  });
  it('keeps brand clients readable on READ for whoever reads them through creating bookings', () => {
    const staff = {
      ...authorizeTestToken({
        sub: 'user-2',
        role: UserRole.USER,
        brandMemberships: [],
        locationMemberships: [
          { locationId: 'loc-1', brandId: 'brand-1', role: BusinessRole.STAFF },
        ],
      }),
      permissions: {
        'L:loc-1': {
          [Claim.BOOKING]: PermissionAccess.READ_WRITE,
        },
      },
    };
    const scope = { brandId: 'brand-1', locationIds: ['loc-1'] };
    const reader = narrowClaims(staff, { ...scope, level: AiAccessLevel.READ });
    expect(
      hasRequiredPermissions(reader, [Read(Claim.CLIENT)], {
        brandId: 'brand-1',
      }),
    ).toBe(true);
    expect(
      hasRequiredPermissions(reader, [Write(Claim.BOOKING)], {
        locationId: 'loc-1',
      }),
    ).toBe(false);

    const outside = narrowClaims(
      {
        ...staff,
        permissions: { 'L:loc-1': { [Claim.BOOKING]: PermissionAccess.READ } },
      },
      { ...scope, level: AiAccessLevel.READ },
    );
    expect(
      hasRequiredPermissions(outside, [Read(Claim.CLIENT)], {
        brandId: 'brand-1',
      }),
    ).toBe(false);
  });
});
