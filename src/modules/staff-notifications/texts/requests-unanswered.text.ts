import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationRequestsUnansweredData } from '../interfaces/staff-notification-requests-unanswered-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { calendarDay, cardText, withMore } from './staff-text.format.js';

/** «3 заявки за 4 декабря» and who asked. */
export function requestsUnansweredText(
  { day, count, clientNames }: StaffNotificationRequestsUnansweredData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const requests = `${count} ${russianPlural(count, 'заявка', 'заявки', 'заявок')} за ${calendarDay(day, context)}`;
  return cardText({
    tone: 'wait',
    title: 'Заявки без ответа',
    lines: clientNames.length
      ? [requests, withMore(clientNames, count)]
      : [requests],
    place: context.place,
  });
}
