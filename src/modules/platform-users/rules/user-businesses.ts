import { BusinessRole } from '@prisma/client';
import { AccessRole } from '../../access/directory/interfaces/access-role.interface.js';
import { PlatformUserBusiness } from '../interfaces/platform-user-business.interface.js';

const RANK: Record<BusinessRole, number> = {
  [BusinessRole.OWNER]: 0,
  [BusinessRole.MANAGER]: 1,
  [BusinessRole.STAFF]: 2,
};

/**
 * The businesses of one person from their roles: living ones first, then by name. Roles of unknown businesses are
 * left out.
 */
export function userBusinesses(
  roles: readonly AccessRole[],
  brands: ReadonlyMap<string, { name: string; deletedAt: Date | null }>,
  locationNames: ReadonlyMap<string, string>,
): PlatformUserBusiness[] {
  const businesses = new Map<string, PlatformUserBusiness>();
  for (const { brandId, locationId, role } of roles) {
    const brand = brands.get(brandId);
    if (!brand) continue;
    const business = businesses.get(brandId) ?? {
      brandId,
      name: brand.name,
      deletedAt: brand.deletedAt,
      brandRole: null,
      role,
      locations: [],
    };
    businesses.set(brandId, business);
    if (RANK[role] < RANK[business.role]) business.role = role;
    if (!locationId) business.brandRole = role;
    else
      business.locations.push({
        locationId,
        name: locationNames.get(locationId) ?? '',
        role,
      });
  }
  return [...businesses.values()].sort(
    (a, b) =>
      Number(!!a.deletedAt) - Number(!!b.deletedAt) ||
      a.name.localeCompare(b.name, 'ru'),
  );
}
