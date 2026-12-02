import { SmsMessageKind } from '@prisma/client';

/** Kinds of SMS a location writes the text of. */
export type SmsTextKind = Exclude<SmsMessageKind, 'TEST'>;

/** Texts used while a location keeps its own text null (docs/client-notifications-api.md, «Тексты»). */
export const SMS_DEFAULT_TEXTS: Record<SmsTextKind, string> = {
  [SmsMessageKind.SELF_BOOKED]: '{salon}: вы записаны на {date} в {time}',
  [SmsMessageKind.STAFF_CREATED]: '{salon}: вы записаны на {date} в {time}',
  [SmsMessageKind.SELF_RESCHEDULED]:
    '{salon}: запись перенесена на {date} в {time}',
  [SmsMessageKind.STAFF_RESCHEDULED]:
    '{salon}: запись перенесена на {date} в {time}',
  [SmsMessageKind.REQUEST_CONFIRMED]:
    '{salon}: запись на {date} в {time} подтверждена',
  [SmsMessageKind.STAFF_CANCELLED]:
    '{salon}: запись на {date} в {time} отменена',
  [SmsMessageKind.REMINDER]: '{salon}: ждём вас {date} в {time} {link}',
  [SmsMessageKind.REVIEW_REQUEST]:
    '{salon}: спасибо за визит! Оцените его: {link}',
};

/** The test SMS a staff member sends to their own phone. */
export const SMS_TEST_TEXT = '{salon}: тестовое сообщение';
