import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationInvitationData } from '../interfaces/staff-notification-invitation-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText } from './staff-text.format.js';

export function invitationAcceptedText(
  { name, roleTitle }: StaffNotificationInvitationData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: 'good',
    title: 'Новый сотрудник в команде',
    subject: name,
    lines: roleTitle ? [roleTitle] : [],
    place,
  });
}
