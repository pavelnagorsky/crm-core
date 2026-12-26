import { Booking } from '@prisma/client';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { ClientChangePolicy } from '../../bookings/interfaces/client-change-policy.interface.js';
import { canClientManageBooking } from '../../bookings/rules/booking-client.rules.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';

/** Null: the client may move and cancel it. */
export function changeRefusal(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now: Date,
): ChangeRefusal | null {
  if (!isAhead(booking, now)) return ChangeRefusal.OVER;
  if (!policy.clientChangesEnabled) return ChangeRefusal.SALON_ONLY;
  return canClientManageBooking(booking, policy, now)
    ? null
    : ChangeRefusal.LATE;
}

export function isAhead(
  { status, startAt }: Pick<Booking, 'status' | 'startAt'>,
  now: Date,
): boolean {
  return (
    startAt > now &&
    [BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(
      status as BookingStatus,
    )
  );
}
