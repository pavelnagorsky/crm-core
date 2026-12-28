import { AiFeature, AiNoticeKind } from '@prisma/client';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationAiData } from '../interfaces/staff-notification-ai-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { calendarDay, cardText } from './staff-text.format.js';

const COUNT = new Intl.NumberFormat('ru-RU');

/** What runs out, what to do and what still works. */
interface Wording {
  title: string;
  more: string[];
  rest: string;
}

function teamWording(
  { renewsOn }: StaffNotificationAiData['requests'],
  context: StaffNotificationTextContext,
): Wording {
  return {
    title: renewsOn ? 'Запросы к ИИ' : 'Пробные запросы к ИИ',
    more: renewsOn
      ? [
          `Запросы обновятся ${calendarDay(renewsOn, context)}`,
          'Нужно больше - напишите нам',
        ]
      : ['После оплаты тарифа запросов станет больше'],
    rest: 'Остальное в боте работает',
  };
}

function clientWording({
  renewsOn,
}: StaffNotificationAiData['requests']): Wording {
  return {
    title: renewsOn ? 'Диалоги с ИИ' : 'Пробные диалоги с ИИ',
    more: [
      renewsOn
        ? 'Возьмите больший пакет или напишите нам'
        : 'Выберите пакет, чтобы ИИ отвечал дальше',
    ],
    rest: 'Бот для клиентов записывает кнопками',
  };
}

export function aiNoticeText(
  { feature, notice, requests }: StaffNotificationAiData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const { used, limit } = requests;
  const { title, more, rest } =
    feature === AiFeature.CLIENT_BOOKING
      ? clientWording(requests)
      : teamWording(requests, context);
  const { place } = context;
  switch (notice) {
    case AiNoticeKind.REQUESTS_LOW:
      return cardText({
        tone: 'wait',
        title: `${title} заканчиваются`,
        lines: [
          `Использовано ${COUNT.format(used)} из ${COUNT.format(limit)}`,
          ...more,
        ],
        place,
      });
    case AiNoticeKind.REQUESTS_OVER:
      return cardText({
        tone: 'bad',
        title: `${title} закончились`,
        lines: [...more, rest],
        place,
      });
  }
}
