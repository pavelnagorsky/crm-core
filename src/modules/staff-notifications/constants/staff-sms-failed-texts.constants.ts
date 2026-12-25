import { SmsMessageKind } from '@prisma/client';

/** Undelivered messages about one visit; the date and time of it follow. */
export const STAFF_SMS_FAILED_VISIT_TEXTS: Partial<
  Record<SmsMessageKind, string>
> = {
  [SmsMessageKind.SELF_BOOKED]: 'Подтверждение записи на',
  [SmsMessageKind.SELF_RESCHEDULED]: 'Подтверждение переноса на',
  [SmsMessageKind.REQUEST_CONFIRMED]: 'Подтверждение заявки на',
  [SmsMessageKind.STAFF_CREATED]: 'Сообщение о записи на',
  [SmsMessageKind.STAFF_RESCHEDULED]: 'Сообщение о переносе на',
  [SmsMessageKind.STAFF_CANCELLED]: 'Сообщение об отмене на',
  [SmsMessageKind.REMINDER]: 'Напоминание о записи на',
  [SmsMessageKind.SESSION_STAFF_CHANGED]: 'Сообщение о смене тренера на',
  [SmsMessageKind.SESSION_CANCELLED]: 'Сообщение об отмене занятия на',
  [SmsMessageKind.WAITLIST_ENROLLED]: 'Сообщение о записи из листа ожидания на',
};

/** Undelivered messages where the visit time says nothing. */
export const STAFF_SMS_FAILED_TEXTS: Partial<Record<SmsMessageKind, string>> = {
  [SmsMessageKind.REVIEW_REQUEST]: 'Просьба об отзыве',
  [SmsMessageKind.SERIES_ENROLLED]: 'Сообщение о записи на повтор занятий',
  [SmsMessageKind.SERIES_CHANGED]: 'Сообщение об изменении повтора занятий',
  [SmsMessageKind.SERIES_ENDED]: 'Сообщение о конце повтора занятий',
  [SmsMessageKind.SERIES_LEFT]: 'Сообщение о выходе из повтора занятий',
  [SmsMessageKind.CERTIFICATE_LINK]: 'Ссылка на сертификат',
  [SmsMessageKind.CERTIFICATE_REDEEMED]: 'Оплата сертификатом',
  [SmsMessageKind.CERTIFICATE_EXPIRING]: 'Сертификат скоро истечёт',
  [SmsMessageKind.ABONEMENT_EXPIRING]: 'Абонемент скоро истечёт',
  [SmsMessageKind.BONUS_EARNED]: 'Сообщение о бонусах',
  [SmsMessageKind.BONUS_REFERRAL]: 'Бонусы за рекомендацию',
  [SmsMessageKind.BONUS_EXPIRING]: 'Бонусы скоро сгорят',
  [SmsMessageKind.LEVEL_UP]: 'Новый уровень клиента',
  [SmsMessageKind.LEVEL_EXPIRING]: 'Уровень скоро закончится',
  [SmsMessageKind.TEST]: 'Тестовое сообщение',
  [SmsMessageKind.MAILING_REPEAT]: 'Рассылка «Пора повторить»',
  [SmsMessageKind.MAILING_LAPSED]: 'Рассылка «Давно не был»',
  [SmsMessageKind.MAILING_BIRTHDAY]: 'Поздравление с днём рождения',
  [SmsMessageKind.MAILING_CAMPAIGN]: 'Разовая рассылка',
  [SmsMessageKind.MAILING_TEST]: 'Пробная рассылка',
};
