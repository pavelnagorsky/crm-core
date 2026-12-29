import { BookingStatus } from '@prisma/client';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';
import { OpenedBookingAction } from '../interfaces/staff-booking-card-action.type.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { bookingCardState, onlyPerformer } from './staff-booking-card.rules.js';

const { WAITING, ACTIVE } = StaffBookingCardState;

/**
 * What a person who manages the booking may do with it now. A visit of several masters and a seat in a group class are
 * moved in the cabinet. A late client is moved too, so a visit that goes on has the same buttons and «Не пришёл клиент».
 */
export function openedBookingActions(
  booking: StaffNoticeCardBooking,
  mayReturnCompleted: boolean,
  now: Date,
): OpenedBookingAction[] {
  const state = bookingCardState(booking, now);
  const move: OpenedBookingAction[] =
    !booking.groupSessionId && onlyPerformer(booking.items) ? ['move'] : [];
  if (state === WAITING) return ['confirm', ...move, 'cancel'];
  if (state !== ACTIVE) return [];
  switch (booking.status) {
    case BookingStatus.CONFIRMED:
      return booking.startAt > now
        ? [...move, 'cancel']
        : ['noShow', ...move, 'cancel'];
    case BookingStatus.COMPLETED:
      return mayReturnCompleted ? ['noShow'] : [];
    case BookingStatus.NO_SHOW:
      return ['restore'];
    default:
      return [];
  }
}
