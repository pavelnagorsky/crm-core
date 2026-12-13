import { SmsMessageKind } from '@prisma/client';

/** Kinds of SMS a location writes the text of. */
export type SmsTextKind = Exclude<SmsMessageKind, 'TEST'>;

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

/**
 * Bonus and level texts (docs/loyalty-stage2-api.md, section 12). Their variables and length check
 * (a bonus text family) come with the bonus notices of step 5.
 */
export const SMS_BONUS_KINDS: readonly SmsMessageKind[] = [
  SmsMessageKind.BONUS_EARNED,
  SmsMessageKind.BONUS_REFERRAL,
  SmsMessageKind.BONUS_EXPIRING,
  SmsMessageKind.LEVEL_UP,
  SmsMessageKind.LEVEL_EXPIRING,
];

/** Texts used while a location keeps its own text null (docs/client-notifications-api.md, «Тексты»). */
export const SMS_DEFAULT_TEXTS: Record<SmsTextKind, string> = {
  [SmsMessageKind.SELF_BOOKED]: '{salon}: вы записаны на {date} в {time} {link}',
  [SmsMessageKind.STAFF_CREATED]: '{salon}: вы записаны на {date} в {time} {link}',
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
    '{salon}: спасибо, что посоветовали нас {friend}! Дарим {amount}, всего у вас {balance}',
  [SmsMessageKind.BONUS_EXPIRING]:
    '{salon}: ваши {balanceText} сгорят {date}. Запишитесь и оплатите ими часть визита: {link}',
  [SmsMessageKind.LEVEL_UP]:
    '{salon}: поздравляем, у вас уровень {level}! Теперь {reward}',
  [SmsMessageKind.LEVEL_EXPIRING]:
    '{salon}: чтобы сохранить {level} и {reward}, до {date} осталось {amount} покупок. Записаться: {link}',
};

/** The test SMS a staff member sends to their own phone. */
export const SMS_TEST_TEXT = '{salon}: тестовое сообщение';
