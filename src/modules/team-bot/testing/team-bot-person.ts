import { UserRole } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

/** A person with the claim in the locations `loc-1` and `loc-2` of `brand`. */
export function personWith(...claims: Claim[]): TokenPayloadDto {
  const locationIds = ['loc-1', 'loc-2'];
  const grants = Object.fromEntries(
    claims.map((claim) => [claim, PermissionAccess.READ_WRITE]),
  );
  return {
    sub: 'olga',
    role: UserRole.USER,
    brandMemberships: [],
    locationMemberships: locationIds.map((locationId) => ({
      locationId,
      brandId: 'brand',
      role: 'STAFF',
      inherited: false,
    })),
    permissions: Object.fromEntries(
      locationIds.map((id) => [`${PermissionScope.LOCATION}:${id}`, grants]),
    ),
  } as TokenPayloadDto;
}
