import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Read } from '../../../access/utils/permission.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';

/** The caller reads every booking of the location. */
export function readsAllBookings(
  token: TokenPayloadDto,
  locationId: string,
): boolean {
  return hasPermission(token, Read(Claim.BOOKING), locationId);
}

/** The caller reads only bookings they take part in. */
export function readsOwnBookings(
  token: TokenPayloadDto,
  locationId: string,
): boolean {
  return (
    !readsAllBookings(token, locationId) &&
    hasPermission(token, Read(Claim.BOOKING_OWN), locationId)
  );
}

/**
 * The caller can open the booking: `booking:read`, or `booking.own:read` and they are one of
 * its staff. `ownStaffId` is their active staff profile in the location, if any.
 */
export function canOpenBooking(
  token: TokenPayloadDto,
  locationId: string,
  staffIds: readonly string[],
  ownStaffId: string | undefined,
): boolean {
  if (readsAllBookings(token, locationId)) return true;
  return (
    readsOwnBookings(token, locationId) &&
    ownStaffId !== undefined &&
    staffIds.includes(ownStaffId)
  );
}

/** The caller can open an order of the location: `order:read`. */
export function canOpenOrder(
  token: TokenPayloadDto,
  locationId: string,
): boolean {
  return hasPermission(token, Read(Claim.ORDER), locationId);
}
