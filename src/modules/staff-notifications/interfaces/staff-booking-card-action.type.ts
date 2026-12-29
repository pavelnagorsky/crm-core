/** What a person may do with a booking from the card of a notification. */
export type StaffBookingCardAction = 'confirm' | 'move' | 'cancel';

/** And from the booking they opened. */
export type OpenedBookingAction = StaffBookingCardAction | 'noShow' | 'restore';
