import { SubscriptionNoticeKind } from '@prisma/client';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationSubscriptionData } from '../interfaces/staff-notification-subscription-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText, instantDay } from './staff-text.format.js';

const NOTICES: Record<
  SubscriptionNoticeKind,
  {
    tone: TelegramCardText['tone'];
    title: string;
    line: string;
    until: boolean;
  }
> = {
  [SubscriptionNoticeKind.TRIAL_ENDING]: {
    tone: 'wait',
    title: 'Пробный период заканчивается',
    line: 'Оплатите подписку, чтобы продолжить работу',
    until: true,
  },
  [SubscriptionNoticeKind.PERIOD_ENDING]: {
    tone: 'wait',
    title: 'Оплаченный период заканчивается',
    line: 'Продлите подписку заранее',
    until: true,
  },
  [SubscriptionNoticeKind.AI_TRIAL_ENDING]: {
    tone: 'wait',
    title: 'Проба ИИ для клиентов заканчивается',
    line: 'Выберите пакет, чтобы ИИ отвечал дальше',
    until: true,
  },
  [SubscriptionNoticeKind.AI_PERIOD_ENDING]: {
    tone: 'wait',
    title: 'Оплата ИИ для клиентов заканчивается',
    line: 'Продлите пакет заранее',
    until: true,
  },
  [SubscriptionNoticeKind.ACCESS_LIMITED]: {
    tone: 'bad',
    title: 'Доступ ограничен',
    line: 'Оплатите подписку, чтобы снять ограничения',
    until: false,
  },
  [SubscriptionNoticeKind.ACCESS_ENDED]: {
    tone: 'bad',
    title: 'Подписка закончилась',
    line: 'Оплатите её, чтобы не потерять доступ',
    until: false,
  },
};

export function subscriptionNoticeText(
  { notice, endsAt }: StaffNotificationSubscriptionData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const { tone, title, line, until } = NOTICES[notice];
  return cardText({
    tone,
    title,
    lines: [
      ...(until && endsAt ? [`До ${instantDay(endsAt, context)}`] : []),
      line,
    ],
    place: context.place,
  });
}
