import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationClientBotData } from '../interfaces/staff-notification-client-bot-data.interface.js';
import { StaffNotificationClientWaitingData } from '../interfaces/staff-notification-client-waiting-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText } from './staff-text.format.js';

const TROUBLES: Record<
  StaffNotificationClientBotData['trouble'],
  Pick<TelegramCardText, 'title' | 'lines'>
> = {
  BROKEN: {
    title: 'Бот салона отключён в Telegram',
    lines: [
      'Клиенты не могут писать в бота, напоминания уходят по SMS. Если бота удалили в Telegram, создайте нового.',
    ],
  },
  OWNER_LOST: {
    title: 'Бот принадлежит прежнему владельцу',
    lines: ['Он может читать новые сообщения клиентов. Создайте своего бота.'],
  },
};

export function clientWaitingText(
  { clientName, messageText, isReminder }: StaffNotificationClientWaitingData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: 'wait',
    title: isReminder ? 'Клиент ждёт уже 15 минут' : 'Клиент ждёт ответа',
    subject: clientName || 'Клиент',
    lines: messageText ? [] : ['Прислал фото'],
    quote: messageText,
    place,
  });
}

export function clientBotNoticeText(
  { trouble }: StaffNotificationClientBotData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({ tone: 'bad', ...TROUBLES[trouble], place });
}
