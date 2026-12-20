import { SmsMessageKind } from '@prisma/client';

/** Kinds of a mailing (docs/mailings-api.md): their texts live in the mailing scenarios and campaigns. */
export const SMS_MAILING_KINDS = [
  SmsMessageKind.MAILING_REPEAT,
  SmsMessageKind.MAILING_LAPSED,
  SmsMessageKind.MAILING_BIRTHDAY,
  SmsMessageKind.MAILING_CAMPAIGN,
  SmsMessageKind.MAILING_TEST,
] as const;

/** Kinds of SMS a location writes the text of. */
export type SmsTextKind = Exclude<
  SmsMessageKind,
  'TEST' | (typeof SMS_MAILING_KINDS)[number]
>;

/** Kinds about a certificate: their texts use the certificate variables (docs/loyalty-stage1-api.md, section 9). */
export const SMS_CERTIFICATE_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.CERTIFICATE_LINK,
  SmsMessageKind.CERTIFICATE_REDEEMED,
  SmsMessageKind.CERTIFICATE_EXPIRING,
];

/** Kinds about an abonement: their texts use the abonement variables (docs/loyalty-stage3-api.md, section 11). */
export const SMS_ABONEMENT_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.ABONEMENT_EXPIRING,
];

/** Kinds about bonuses and levels: their texts use the bonus variables (docs/loyalty-stage2-api.md, section 12). */
export const SMS_BONUS_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.BONUS_EARNED,
  SmsMessageKind.BONUS_REFERRAL,
  SmsMessageKind.BONUS_EXPIRING,
  SmsMessageKind.LEVEL_UP,
  SmsMessageKind.LEVEL_EXPIRING,
];

/** Kinds about one group session: their texts may name the service and the reason. */
export const SMS_SESSION_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.SESSION_STAFF_CHANGED,
  SmsMessageKind.SESSION_CANCELLED,
  SmsMessageKind.WAITLIST_ENROLLED,
];

/** Kinds about a series of group sessions: one message for all its bookings (docs/companies-groups-tech.md, 8.3). */
export const SMS_SERIES_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.SERIES_ENROLLED,
  SmsMessageKind.SERIES_CHANGED,
  SmsMessageKind.SERIES_ENDED,
  SmsMessageKind.SERIES_LEFT,
];

/** Kinds that go about a cancelled booking; the others about a confirmed one. */
export const SMS_CANCELLATION_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.STAFF_CANCELLED,
  SmsMessageKind.SESSION_CANCELLED,
];

/** Texts used while a location keeps its own text null (docs/client-notifications-api.md, «Тексты»). */
export const SMS_DEFAULT_TEXTS: Record<SmsTextKind, string> = {
  [SmsMessageKind.SELF_BOOKED]:
    '{salon}: вы записаны на {date} в {time} {link}',
  [SmsMessageKind.STAFF_CREATED]:
    '{salon}: вы записаны на {date} в {time} {link}',
  [SmsMessageKind.SELF_RESCHEDULED]:
    '{salon}: запись перенесена на {date} в {time}',
  [SmsMessageKind.STAFF_RESCHEDULED]:
    '{salon}: запись перенесена на {date} в {time}',
  [SmsMessageKind.REQUEST_CONFIRMED]:
    '{salon}: запись на {date} в {time} подтверждена',
  [SmsMessageKind.STAFF_CANCELLED]:
    '{salon}: запись на {date} в {time} отменена',
  [SmsMessageKind.SESSION_STAFF_CHANGED]:
    '{salon}: занятие «{service}» {date} в {time} проведёт {staff}. Ждём вас!',
  [SmsMessageKind.SESSION_CANCELLED]:
    '{salon}: извините, занятие «{service}» {date} в {time} отменено. {reason}',
  [SmsMessageKind.WAITLIST_ENROLLED]:
    '{salon}: место освободилось, вы записаны на «{service}» {date} в {time}. Отменить: {link}',
  [SmsMessageKind.SERIES_ENROLLED]:
    '{salon}: вы записаны на «{service}» {days} в {time}, с {date}',
  [SmsMessageKind.SERIES_CHANGED]:
    '{salon}: «{service}» теперь {days} в {time}, с {date}. Ведёт {staff}',
  [SmsMessageKind.SERIES_ENDED]:
    '{salon}: с {date} нет занятий «{service}». {reason} Запись: {link}',
  [SmsMessageKind.SERIES_LEFT]:
    '{salon}: с {date} вы больше не записаны на «{service}». Записаться снова: {link}',
  [SmsMessageKind.REMINDER]: '{salon}: ждём вас {date} в {time} {link}',
  [SmsMessageKind.REVIEW_REQUEST]:
    '{salon}: спасибо за визит! Оцените его: {link}',
  [SmsMessageKind.CERTIFICATE_LINK]:
    '{salon}: подарочный сертификат на {amount}, действует до {validUntil}. {link}',
  [SmsMessageKind.CERTIFICATE_REDEEMED]:
    '{salon}: сертификатом оплачено {amount}, остаток {balance}',
  [SmsMessageKind.CERTIFICATE_EXPIRING]:
    '{salon}: на сертификате {balance}, успейте потратить до {validUntil}. {link}',
  [SmsMessageKind.ABONEMENT_EXPIRING]:
    '{salon}: у вас {visits} по абонементу «{name}». Успейте до {validUntil}: {link}',
  // Bonuses and levels (docs/loyalty-stage2-api.md, section 12).
  [SmsMessageKind.BONUS_EARNED]:
    '{salon}: +{amount}, всего у вас {balance}. Ими можно оплатить часть следующего визита',
  [SmsMessageKind.BONUS_REFERRAL]:
    '{salon}: спасибо за рекомендацию! {friend} уже у нас. Дарим вам {amount}, всего {balance}',
  [SmsMessageKind.BONUS_EXPIRING]:
    '{salon}: ваши {balanceText} сгорят {date}. Запишитесь и оплатите ими часть визита: {link}',
  [SmsMessageKind.LEVEL_UP]:
    '{salon}: поздравляем, у вас уровень {level}! Теперь {reward}',
  [SmsMessageKind.LEVEL_EXPIRING]:
    '{salon}: уровень {level} сохранится при покупках на {amount} до {date}. {link}',
};

/** The test SMS a staff member sends to their own phone. */
export const SMS_TEST_TEXT = '{salon}: тестовое сообщение';
