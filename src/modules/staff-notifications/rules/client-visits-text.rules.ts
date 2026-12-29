import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { dayText } from '../../../shared/time/date-text.js';
import { ClientBookingSummary } from '../../bookings/interfaces/client-booking-summary.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';

type Clock = Pick<StaffNotificationTextContext, 'timezone' | 'now'>;

/** «первый визит», «4 визита, последний 12 ноября», as in the booking dialog of the cabinet. */
export function clientVisitsText(
  { visits, lastVisit }: Pick<ClientBookingSummary, 'visits' | 'lastVisit'>,
  { timezone, now }: Clock,
): string {
  if (!visits || !lastVisit) return 'первый визит';
  const last = dayText(lastVisit.booking.startAt, timezone, now);
  return `${visits} ${russianPlural(visits, 'визит', 'визита', 'визитов')}, последний ${last}`;
}

/** «2 неявки»; null: none. */
export function noShowsText(noShows: number): string | null {
  return noShows
    ? `${noShows} ${russianPlural(noShows, 'неявка', 'неявки', 'неявок')}`
    : null;
}
