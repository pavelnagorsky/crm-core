import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { Claim } from '../enums/claim.enum.js';
import { hasRequiredPermissions } from './has-required-permissions.js';
import { Read } from './permission.js';

/** «Кого позвать?»: the person sees the list of clients and the free time of the whole location. */
export function mayInvite(
  token: TokenPayloadDto,
  place: { brandId: string; locationId: string },
): boolean {
  return [Claim.CLIENT, Claim.BOOKING].every((claim) =>
    hasRequiredPermissions(token, [Read(claim)], place),
  );
}
