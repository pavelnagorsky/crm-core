import { groupLinesForText } from '../../bookings/rules/booking-lines-text.rules.js';
import { withHourly } from '../../bookings/utils/booking-item-hourly.js';
import { OwnVisit } from '../../client-bot-booking/interfaces/own-visit.interface.js';
import { visitMoment } from '../../client-notifications/telegram/rules/booking-card.js';

/**
 * The words a button says for the client: «Прошу перенести запись: суббота, 2 января, 18:30, Маникюр, Центр». The
 * location is named: the words may join a question that is open at another one.
 */
export function changeWish(
  action: 'move' | 'cancel',
  { booking, place }: Pick<OwnVisit, 'booking' | 'place'>,
  now: Date,
): string {
  const what = [
    visitMoment(booking.startAt, place.timezone, now),
    ...groupLinesForText(booking.items.map(withHourly), place.terms.resource),
    place.name,
  ].join(', ');
  return `Прошу ${action === 'move' ? 'перенести' : 'отменить'} запись: ${what}`;
}
