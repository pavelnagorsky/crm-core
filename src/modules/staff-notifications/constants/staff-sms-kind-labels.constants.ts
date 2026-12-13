import { SmsMessageKind } from '@prisma/client';

/** What the failed SMS was, in the staff email. */
export const STAFF_SMS_KIND_LABELS: Record<SmsMessageKind, string> = {
  [SmsMessageKind.SELF_BOOKED]: 'подтверждение онлайн-записи',
  [SmsMessageKind.SELF_RESCHEDULED]: 'перенос записи',
  [SmsMessageKind.REQUEST_CONFIRMED]: 'подтверждение заявки',
  [SmsMessageKind.STAFF_CREATED]: 'новая запись',
  [SmsMessageKind.STAFF_RESCHEDULED]: 'перенос записи',
  [SmsMessageKind.STAFF_CANCELLED]: 'отмена записи',
  [SmsMessageKind.REMINDER]: 'напоминание о записи',
  [SmsMessageKind.REVIEW_REQUEST]: 'просьба об отзыве',
  [SmsMessageKind.CERTIFICATE_LINK]: 'ссылка на сертификат',
  [SmsMessageKind.CERTIFICATE_REDEEMED]: 'оплата сертификатом',
  [SmsMessageKind.CERTIFICATE_EXPIRING]: 'срок сертификата',
  [SmsMessageKind.ABONEMENT_EXPIRING]: 'срок абонемента',
  [SmsMessageKind.BONUS_EARNED]: 'начисление бонусов',
  [SmsMessageKind.BONUS_REFERRAL]: 'бонусы за рекомендацию',
  [SmsMessageKind.BONUS_EXPIRING]: 'сгорание бонусов',
  [SmsMessageKind.LEVEL_UP]: 'новый уровень',
  [SmsMessageKind.LEVEL_EXPIRING]: 'срок уровня',
  [SmsMessageKind.TEST]: 'тестовая SMS',
  [SmsMessageKind.MAILING_REPEAT]: 'рассылка «Пора повторить»',
  [SmsMessageKind.MAILING_LAPSED]: 'рассылка «Давно не был»',
  [SmsMessageKind.MAILING_BIRTHDAY]: 'рассылка «День рождения»',
  [SmsMessageKind.MAILING_CAMPAIGN]: 'рассылка',
  [SmsMessageKind.MAILING_TEST]: 'пробная рассылка',
};
