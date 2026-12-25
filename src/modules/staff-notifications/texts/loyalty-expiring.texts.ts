import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationAbonementsData } from '../interfaces/staff-notification-abonements-data.interface.js';
import { StaffNotificationCertificatesData } from '../interfaces/staff-notification-certificates-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { calendarDay, cardText } from './staff-text.format.js';

/** «2 сертификата до 18 декабря», «Остаток 150,00 BYN». */
export function certificatesExpiringText(
  { count, balance, currency, until }: StaffNotificationCertificatesData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: 'wait',
    title: 'Сертификаты скоро истекут',
    lines: [
      `${count} ${russianPlural(count, 'сертификат', 'сертификата', 'сертификатов')} до ${calendarDay(until, context)}`,
      `Остаток ${MoneyUtils.formatCurrency(balance, currency)}`,
    ],
    place: context.place,
  });
}

/** «3 абонемента, 7 визитов, до 18 декабря». */
export function abonementsExpiringText(
  { count, visits, until }: StaffNotificationAbonementsData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: 'wait',
    title: 'Абонементы скоро истекут',
    lines: [
      [
        `${count} ${russianPlural(count, 'абонемент', 'абонемента', 'абонементов')}`,
        `${visits} ${russianPlural(visits, 'визит', 'визита', 'визитов')}`,
        `до ${calendarDay(until, context)}`,
      ].join(', '),
    ],
    place: context.place,
  });
}
