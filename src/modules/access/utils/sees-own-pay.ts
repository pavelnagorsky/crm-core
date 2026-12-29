import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { Claim } from '../enums/claim.enum.js';
import { hasRequiredPermissions } from './has-required-permissions.js';
import { Read } from './permission.js';

/** «Мой заработок»: the pay of the person where they have a staff card. */
export function seesOwnPay(
  token: TokenPayloadDto,
  place: { brandId: string; locationId: string },
): boolean {
  return [Claim.PAYROLL, Claim.PAYROLL_OWN].some((claim) =>
    hasRequiredPermissions(token, [Read(claim)], place),
  );
}
