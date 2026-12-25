import { Claim } from '../../access/enums/claim.enum.js';
import { UserAccess } from '../../access/interfaces/user-access.interface.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';

/** The person as the permission checks know them, for work done without their request. */
export function staffPrincipal(
  userId: string,
  { role, brandMemberships, locationMemberships, permissions }: UserAccess,
): TokenPayloadDto {
  return {
    sub: userId,
    role,
    brandMemberships,
    locationMemberships,
    permissions,
  };
}

/** The day summary shows the numbers of «Обзор», so it needs the same right. */
export function seesLocationAnalytics(
  principal: TokenPayloadDto,
  locationId: string,
): boolean {
  return hasPermission(
    principal,
    Read(Claim.ANALYTICS_LOCATION),
    locationId,
    true,
  );
}

/** Requests of the whole location wait for this person. */
export function answersRequests(
  principal: TokenPayloadDto,
  locationId: string,
): boolean {
  return hasPermission(principal, Write(Claim.BOOKING), locationId);
}

/** Requests to the person themselves wait for them, as `BookingAccessService.canManage` lets. */
export function answersOwnRequests(
  principal: TokenPayloadDto,
  locationId: string,
): boolean {
  return (
    answersRequests(principal, locationId) ||
    hasPermission(principal, Write(Claim.BOOKING_OWN), locationId)
  );
}
