import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { labelOf } from '../../../../shared/i18n/label-of.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { clientText } from '../../format/client-text.js';
import { dayText, timeText } from '../../../../shared/time/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { namesText } from '../../format/names-text.js';
import { moneyText } from '../../format/money-text.js';
import { ToolRecord } from '../../interfaces/tool-record.interface.js';
import { BookingLineScope } from './interfaces/booking-line-scope.interface.js';

const visitorName = ({
  clientFirstName,
  clientLastName,
}: Pick<BookingWithItems, 'clientFirstName' | 'clientLastName'>) =>
  `${clientFirstName} ${clientLastName}`.trim();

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
  const client = visitorName(booking) || 'Клиент без имени';
  const total = booking.items.reduce(
    (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
    MoneyUtils.decimal(0),
  );
  const parts = [
    `${when} ${client}`,
    namesText(booking.items.map((item) => item.serviceTitle)),
    namesText(booking.items.map((item) => item.staffName)),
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

/** The bookings of the lines, for the buttons under an answer. */
export const bookingRecords = (
  bookings: readonly BookingWithItems[],
  { timezone, now }: Pick<BookingLineScope, 'timezone' | 'now'>,
): ToolRecord[] =>
  bookings.map((booking) => ({
    kind: 'booking',
    id: booking.id,
    clientId: booking.clientId,
    name: visitorName(booking),
    day: dayText(booking.startAt, timezone, now),
    time: timeText(booking.startAt, timezone),
  }));
