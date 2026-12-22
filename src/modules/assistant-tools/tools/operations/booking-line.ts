import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { clientText } from '../../format/client-text.js';
import { dayText, timeText } from '../../format/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { moneyText } from '../../format/money-text.js';
import { BookingLineScope } from './interfaces/booking-line-scope.interface.js';

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * «15:00-16:00 Анна Ковалёва; стрижка, укладка; Мария; Подтверждена; 45,00 BYN [booking_id=... version=4
 * client_id=...]». The total is what the client pays for the services, as the cabinet list shows it.
 */
export function bookingLine(
  booking: BookingWithItems,
  { timezone, currency, now, withDay, statuses }: BookingLineScope,
): string {
  const time = `${timeText(booking.startAt, timezone)}-${timeText(booking.endAt, timezone)}`;
  const when = withDay
    ? `${dayText(booking.startAt, timezone, now)}, ${time}`
    : time;
  const client =
    `${booking.clientFirstName} ${booking.clientLastName}`.trim() ||
    'Клиент без имени';
  const total = booking.items.reduce(
    (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
    MoneyUtils.decimal(0),
  );
  const parts = [
    `${when} ${client}`,
    unique(booking.items.map((item) => item.serviceTitle)).join(', '),
    unique(booking.items.map((item) => item.staffName)).join(', '),
    labelOf(statuses, booking.status),
    moneyText(total, currency),
  ];
  const comment = booking.notes?.trim()
    ? ` Комментарий: ${clientText(booking.notes)}.`
    : '';
  const tail = idTail({
    booking_id: booking.id,
    version: booking.version,
    client_id: booking.clientId,
  });
  return `${parts.join('; ')}.${comment} ${tail}`;
}
