import { UserRole } from '@prisma/client';
import { BrandMembershipPayloadDto } from '../../auth/dto/brand-membership-payload.dto.js';
import { LocationMembershipPayloadDto } from '../../auth/dto/location-membership-payload.dto.js';
import { PermissionClaims } from './permission-claims.interface.js';

/** What the server knows about a signed-in user on every request: kept in the access cache, not in the token. */
export interface UserAccess {
  role: UserRole;
  /** Milliseconds; access tokens issued before this moment are rejected. */
  sessionsRevokedAt: number | null;
  brandMemberships: BrandMembershipPayloadDto[];
  locationMemberships: LocationMembershipPayloadDto[];
  permissions: PermissionClaims;
}
