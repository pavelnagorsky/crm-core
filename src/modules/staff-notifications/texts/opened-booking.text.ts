import { BookingStatus, CancelledBy, Location } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { bookingCardState } from '../rules/staff-booking-card.rules.js';
import { visitFields } from '../rules/staff-notification-data.rules.js';
import { cardText, visitLines, visitWhen } from './staff-text.format.js';

type Title = Pick<TelegramCardText, 'tone' | 'title'>;

/** What is known of the booking without the client: the person does not see it any more. */
export function bookingTitle(
  booking: StaffNoticeCardBooking,
  now: Date,
): Title {
  switch (bookingCardState(booking, now)) {
    case StaffBookingCardState.CANCELLED:
      return {
        tone: 'bad',
        title:
          !booking.deleted && booking.cancelledBy === CancelledBy.CLIENT
            ? 'Отменена клиентом'
            : 'Отменена',
      };
    case StaffBookingCardState.EXPIRED:
      return { tone: 'bad', title: 'Заявка без ответа' };
    case StaffBookingCardState.WAITING:
      return { tone: 'wait', title: 'Ждёт подтверждения' };
    case StaffBookingCardState.ACTIVE:
      if (booking.status === BookingStatus.NO_SHOW)
        return { tone: 'check', title: 'Неявка' };
      return booking.status === BookingStatus.COMPLETED
        ? { tone: 'good', title: 'Визит завершён' }
        : { tone: 'good', title: 'Подтверждена' };
  }
}

/** The booking as it is now; a cancelled one quotes the reason, any other the wish of the client. */
export function openedBookingText(
  booking: StaffNoticeCardBooking,
  { currency }: Pick<Location, 'currency'>,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const { status, cancellationReason, notes } = booking;
  const visit = visitFields(booking);
  const [service, ...places] = visitLines(visit, context);
  const price = MoneyUtils.formatCurrency(
    MoneyUtils.format(booking.total),
    currency,
  );
  const quote = status === BookingStatus.CANCELLED ? cancellationReason : notes;
  return cardText({
    ...bookingTitle(booking, context.now),
    subject:
      `${booking.clientFirstName} ${booking.clientLastName}`.trim() ||
      'Без имени',
    when: visitWhen(visit, context),
    lines: [[service, price].filter(Boolean).join(' · '), ...places],
    quote: quote?.trim() || null,
    place: context.place,
  });
}
