import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationReviewData } from '../interfaces/staff-notification-review-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText } from './staff-text.format.js';

const MAX_RATING = 5;
/** From this rating down the review needs attention. */
const LOW_RATING = 3;

/** «★★★★☆», the client and the master; the words of the client are not kept in the notification. */
export function reviewCreatedText(
  data: StaffNotificationReviewData,
  { terms, place }: StaffNotificationTextContext,
): TelegramCardText {
  const master = data.staffName
    ? `${data.staffName.includes(', ') ? terms.person.plural : terms.person.nom} ${data.staffName}`
    : null;
  const where = [place, master].filter(Boolean).join(' · ');
  return cardText({
    tone: data.rating <= LOW_RATING ? 'wait' : 'good',
    title: 'Новый отзыв',
    subject: data.clientName,
    when: `${'★'.repeat(data.rating)}${'☆'.repeat(MAX_RATING - data.rating)}`,
    place: where ? capitalizeTerm(where) : null,
  });
}
