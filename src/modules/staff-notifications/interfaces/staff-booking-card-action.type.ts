/** What a person may do with a booking from the card of a notification. */
export type StaffBookingCardAction = 'confirm' | 'move' | 'cancel';

/** «Ждём»: the answer to a client who is late. */
export type StaffNoticeCardAction = StaffBookingCardAction | 'wait';

/** And from the booking they opened. */
export type OpenedBookingAction = StaffBookingCardAction | 'noShow' | 'restore';

export type TelegramCardAction = StaffNoticeCardAction | OpenedBookingAction;
