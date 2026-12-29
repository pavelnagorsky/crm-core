import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { Claim } from '../enums/claim.enum.js';
import { hasPermission } from './assert-permission.js';
import { Write } from './permission.js';

/** Whether the person books clients in the location: to anybody, or only to themselves. */
export function canBookIn(token: TokenPayloadDto, locationId: string): boolean {
  return [Claim.BOOKING, Claim.BOOKING_OWN].some((claim) =>
    hasPermission(token, Write(claim), locationId),
  );
}
