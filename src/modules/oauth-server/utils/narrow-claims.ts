import { AiAccessLevel, UserRole } from '@prisma/client';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { PermissionClaims } from '../../access/interfaces/permission-claims.interface.js';
import { PermissionGrants } from '../../access/interfaces/permission-grants.interface.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ConnectionScope } from '../interfaces/connection-scope.interface.js';

function readOnly(grants: PermissionGrants): PermissionGrants {
  const result: PermissionGrants = {};
  for (const [claim, access] of Object.entries(grants) as [
    keyof PermissionGrants,
    PermissionAccess,
  ][]) {
    if (
      access === PermissionAccess.READ ||
      access === PermissionAccess.READ_WRITE
    )
      result[claim] = PermissionAccess.READ;
  }
  return result;
}

/**
 * The person's current access cut to a BRAND connection: the chosen locations (`L:`), the brand (`B:`) and its shared
 * claims (`G:`), and the memberships of that brand. The platform-wide `'*'` never passes and the role becomes USER, so
 * the audit does not write the person as SUPPORT. READ keeps only reading, brand clients included when the person reads them through bookings. Brand-level claims (analytics.brand) stay
 * with a part of the locations: a tool reading by brand filters by the connection's locations itself.
 */
export function narrowClaims(
  user: TokenPayloadDto,
  scope: ConnectionScope,
): TokenPayloadDto {
  const keep = new Set<string>([
    `B:${scope.brandId}`,
    `G:${scope.brandId}`,
    ...scope.locationIds.map((id) => `L:${id}`),
  ]);
  const permissions: PermissionClaims = {};
  for (const [key, grants] of Object.entries(user.permissions ?? {})) {
    if (!keep.has(key) || Array.isArray(grants)) continue;
    permissions[key as `B:${string}`] = { ...(grants as PermissionGrants) };
  }
  const locations = new Set(scope.locationIds);
  const scoped: TokenPayloadDto = {
    ...user,
    role: UserRole.USER,
    permissions,
    brandMemberships: user.brandMemberships.filter(
      (row) => row.brandId === scope.brandId,
    ),
    locationMemberships: user.locationMemberships.filter(
      (row) => row.brandId === scope.brandId && locations.has(row.locationId),
    ),
  };
  if (scope.level !== AiAccessLevel.READ) return scoped;
  return { ...scoped, permissions: readOnlyClaims(scoped, scope.brandId) };
}

/**
 * Only reading. Brand clients stay readable for whoever reads them in the cabinet through creating bookings
 * (`canReadBrandClients`): a READ connection sees what the person sees.
 */
function readOnlyClaims(
  scoped: TokenPayloadDto,
  brandId: string,
): PermissionClaims {
  const result: PermissionClaims = {};
  for (const [key, grants] of Object.entries(scoped.permissions ?? {}))
    result[key as `B:${string}`] = readOnly(grants as PermissionGrants);
  if (canReadBrandClients(scoped, brandId)) {
    const shared = `G:${brandId}` as const;
    result[shared] = {
      ...result[shared],
      [Claim.CLIENT]: PermissionAccess.READ,
    };
  }
  return result;
}
