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
    /** What the date of the notice is; null: it says nothing to the reader. */
    date: string | null;
  }
> = {
  [SubscriptionNoticeKind.TRIAL_ENDING]: {
    tone: 'wait',
    title: 'Пробный период заканчивается',
    line: 'Оплатите подписку, чтобы продолжить работу',
    date: 'До',
  },
  [SubscriptionNoticeKind.PERIOD_ENDING]: {
    tone: 'wait',
    title: 'Оплаченный период заканчивается',
    line: 'Продлите подписку заранее',
    date: 'До',
  },
  [SubscriptionNoticeKind.AI_TRIAL_ENDING]: {
    tone: 'wait',
    title: 'Проба ИИ для клиентов заканчивается',
    line: 'Выберите пакет, чтобы ИИ отвечал дальше',
    date: 'До',
  },
  [SubscriptionNoticeKind.AI_PERIOD_ENDING]: {
    tone: 'wait',
    title: 'Оплата ИИ для клиентов заканчивается',
    line: 'Продлите пакет заранее',
    date: 'До',
  },
  [SubscriptionNoticeKind.ACCESS_LIMITED]: {
    tone: 'bad',
    title: 'Доступ ограничен',
    line: 'Оплатите подписку, чтобы снять ограничения',
    date: null,
  },
  [SubscriptionNoticeKind.ACCESS_ENDED]: {
    tone: 'bad',
    title: 'Подписка закончилась',
    line: 'Оплатите её, чтобы не потерять доступ',
    date: null,
  },
  [SubscriptionNoticeKind.RENEWAL_UPCOMING]: {
    tone: 'wait',
    title: 'Скоро продлим подписку',
    line: 'Оплату спишем с карты сами',
    date: 'Спишем',
  },
  [SubscriptionNoticeKind.RENEWAL_INVOICED]: {
    tone: 'wait',
    title: 'Ждём оплату по счёту',
    line: 'Пока заявка открыта, с карты ничего не спишем',
    date: 'Подписка до',
  },
  [SubscriptionNoticeKind.RENEWAL_FAILED]: {
    tone: 'bad',
    title: 'Не получилось списать оплату',
    line: 'Оплатите подписку сами или проверьте карту',
    date: null,
  },
  [SubscriptionNoticeKind.RENEWAL_UNKNOWN]: {
    tone: 'bad',
    title: 'Не знаем, прошла ли оплата',
    line: 'Проверьте, ушли ли деньги с карты. Не ушли - оплатите подписку сами',
    date: null,
  },
  [SubscriptionNoticeKind.RENEWAL_PRICE_CHANGED]: {
    tone: 'wait',
    title: 'Цена подписки изменится',
    line: 'С этого дня будем списывать новую сумму',
    date: 'Новая цена с',
  },
  [SubscriptionNoticeKind.AI_RENEWAL_UPCOMING]: {
    tone: 'wait',
    title: 'Скоро продлим ИИ для клиентов',
    line: 'Оплату спишем с карты сами',
    date: 'Спишем',
  },
  [SubscriptionNoticeKind.AI_RENEWAL_INVOICED]: {
    tone: 'wait',
    title: 'Ждём оплату по счёту за ИИ',
    line: 'Пока заявка открыта, с карты ничего не спишем',
    date: 'Пакет до',
  },
  [SubscriptionNoticeKind.AI_RENEWAL_FAILED]: {
    tone: 'bad',
    title: 'Не получилось списать оплату за ИИ',
    line: 'Оплатите пакет сами или проверьте карту',
    date: null,
  },
  [SubscriptionNoticeKind.AI_RENEWAL_UNKNOWN]: {
    tone: 'bad',
    title: 'Не знаем, прошла ли оплата за ИИ',
    line: 'Проверьте, ушли ли деньги с карты. Не ушли - оплатите пакет сами',
    date: null,
  },
  [SubscriptionNoticeKind.AI_RENEWAL_PRICE_CHANGED]: {
    tone: 'wait',
    title: 'Цена ИИ для клиентов изменится',
    line: 'С этого дня будем списывать новую сумму',
    date: 'Новая цена с',
  },
};

export function subscriptionNoticeText(
  { notice, endsAt }: StaffNotificationSubscriptionData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  const { tone, title, line, date } = NOTICES[notice];
  return cardText({
    tone,
    title,
    lines: [
      ...(date && endsAt ? [`${date} ${instantDay(endsAt, context)}`] : []),
      line,
    ],
    place: context.place,
  });
}
