import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { dateTimeText } from '../../../shared/time/date-text.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import {
  STAFF_SMS_FAILED_TEXTS,
  STAFF_SMS_FAILED_VISIT_TEXTS,
} from '../constants/staff-sms-failed-texts.constants.js';
import { STAFF_SMS_BALANCE_CURRENCY } from '../constants/staff-notification-summary.constants.js';
import { STAFF_SMS_PROVIDER_NAMES } from '../constants/staff-sms-provider-names.constants.js';
import { StaffNotificationSmsBalanceData } from '../interfaces/staff-notification-sms-balance-data.interface.js';
import { StaffNotificationSmsFailedData } from '../interfaces/staff-notification-sms-failed-data.interface.js';
import { StaffNotificationSmsServiceData } from '../interfaces/staff-notification-sms-service-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText } from './staff-text.format.js';

const SERVICE_REASONS: Record<SmsServiceError, string> = {
  [SmsServiceError.AUTH_FAILED]: 'Сервис не принимает логин или пароль',
  [SmsServiceError.NO_MONEY]: 'На балансе нет денег',
  [SmsServiceError.BLOCKED]: 'Аккаунт заблокирован',
  [SmsServiceError.BAD_SENDER]: 'Сервис не принимает имя отправителя',
};

/** Which message did not reach the client: «Напоминание о записи на 5 декабря, 14:00». */
export function smsFailedText(
  data: StaffNotificationSmsFailedData,
  { timezone, now, place }: StaffNotificationTextContext,
): TelegramCardText {
  const aboutVisit = STAFF_SMS_FAILED_VISIT_TEXTS[data.smsKind];
  return cardText({
    tone: 'bad',
    title: 'SMS не доставлена',
    subject: data.clientName,
    lines: [
      aboutVisit
        ? `${aboutVisit} ${dateTimeText(new Date(data.startAt), timezone, now)}`
        : (STAFF_SMS_FAILED_TEXTS[data.smsKind] ?? 'Сообщение клиенту'),
    ],
    place,
  });
}

export function smsServiceFailedText(
  data: StaffNotificationSmsServiceData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: 'bad',
    title: 'SMS-сервис не работает',
    subject: STAFF_SMS_PROVIDER_NAMES[data.smsProvider],
    lines: [`${SERVICE_REASONS[data.smsError]}, SMS клиентам не уходят`],
    place,
  });
}

export function smsBalanceLowText(
  { daysLeft, smsLeft, moneyLeft }: StaffNotificationSmsBalanceData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  const days =
    daysLeft > 0
      ? `Хватит примерно на ${daysLeft} ${russianPlural(daysLeft, 'день', 'дня', 'дней')}`
      : 'Хватит меньше чем на день';
  const left =
    smsLeft !== null
      ? `Осталось ${smsLeft} SMS`
      : moneyLeft !== null
        ? `Осталось ${MoneyUtils.formatCurrency(moneyLeft, STAFF_SMS_BALANCE_CURRENCY)}`
        : null;
  return cardText({
    tone: 'wait',
    title: 'Заканчиваются SMS',
    lines: left ? [days, left] : [days],
    place,
  });
}
