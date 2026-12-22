import { Claim } from '../../access/enums/claim.enum.js';
import { hasPermission } from '../../access/utils/assert-permission.js';
import { Read, Write } from '../../access/utils/permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AttentionScope } from '../interfaces/attention-scope.interface.js';

/** Sections of «Требует внимания» the person may see in the location, by their permissions. */
export function attentionScope(
  token: TokenPayloadDto,
  locationId: string,
  brandId: string,
): AttentionScope {
  return {
    booking: hasPermission(token, Read(Claim.BOOKING), locationId, true),
    groupSession: hasPermission(
      token,
      Write(Claim.GROUP_SESSION),
      locationId,
      true,
    ),
    locationSettings: hasPermission(
      token,
      Write(Claim.LOCATION_SETTINGS),
      locationId,
      true,
    ),
    review: hasPermission(token, Read(Claim.REVIEW), locationId, true),
    inventory: hasPermission(token, Read(Claim.INVENTORY), locationId, true),
    staff: hasPermission(token, Write(Claim.STAFF), locationId, true),
    loyalty: hasPermission(token, Read(Claim.LOYALTY), brandId),
    billing: hasPermission(token, Read(Claim.BILLING), brandId),
  };
}
