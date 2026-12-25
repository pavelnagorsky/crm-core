import { AiNoticeKind } from '@prisma/client';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationAiData } from '../interfaces/staff-notification-ai-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { calendarDay, cardText } from './staff-text.format.js';

const COUNT = new Intl.NumberFormat('ru-RU');

export function aiNoticeText(
  { notice, requests }: StaffNotificationAiData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const { used, limit, renewsOn } = requests;
  const more = renewsOn
    ? [
        `Запросы обновятся ${calendarDay(renewsOn, context)}`,
        'Нужно больше - напишите нам',
      ]
    : ['После оплаты тарифа запросов станет больше'];
  const { place } = context;
  switch (notice) {
    case AiNoticeKind.REQUESTS_LOW:
      return cardText({
        tone: 'wait',
        title: `${renewsOn ? 'Запросы' : 'Пробные запросы'} к ИИ заканчиваются`,
        lines: [
          `Использовано ${COUNT.format(used)} из ${COUNT.format(limit)}`,
          ...more,
        ],
        place,
      });
    case AiNoticeKind.REQUESTS_OVER:
      return cardText({
        tone: 'bad',
        title: `${renewsOn ? 'Запросы' : 'Пробные запросы'} к ИИ закончились`,
        lines: [...more, 'Остальное в боте работает'],
        place,
      });
  }
}
