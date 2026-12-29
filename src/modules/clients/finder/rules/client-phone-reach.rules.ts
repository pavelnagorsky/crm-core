import { Staff } from '@prisma/client';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Read, Write } from '../../../access/utils/permission.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { ClientPhoneReach } from '../interfaces/client-phone-reach.interface.js';

/**
 * An administrator of Klendo passes every check of a right, so their platform-wide grant is left out: without a role in
 * the business they see no numbers, and the clients of other people's salons do not pile up in their chat.
 */
export function clientPhoneReach(
  token: TokenPayloadDto,
  brandId: string,
  profiles: readonly Pick<Staff, 'id' | 'locationId'>[],
): ClientPhoneReach {
  const { '*': _platform, ...permissions } = token.permissions ?? {};
  const person: TokenPayloadDto = { ...token, permissions };
  if (hasPermission(person, Read(Claim.CLIENT), brandId))
    return { all: true, locationIds: [], staffIds: [] };
  const locationIds = [
    ...new Set(
      token.locationMemberships
        .filter((row) => row.brandId === brandId)
        .map((row) => row.locationId),
    ),
  ];
  return {
    all: false,
    locationIds: locationIds.filter((id) =>
      hasPermission(person, Write(Claim.BOOKING), id),
    ),
    staffIds: profiles
      .filter(
        ({ locationId }) =>
          locationIds.includes(locationId) &&
          hasPermission(person, Read(Claim.BOOKING_OWN), locationId),
      )
      .map(({ id }) => id),
  };
}
