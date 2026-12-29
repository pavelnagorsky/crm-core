import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import {
  calendarDayText,
  shortDayText,
  weekdayDayText,
} from '../../../shared/time/date-text.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { capitalize } from '../../client-notifications/telegram/rules/booking-card.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { FreeTime } from '../interfaces/free-time.interface.js';

/** «45 BYN», as the client sees money everywhere. */
export function moneyText(amount: string, currency: string): string {
  return MoneyUtils.formatCurrencyShort(amount, currency);
}

/** «Суббота, 2 января», «Завтра, 31 декабря» for YYYY-MM-DD. */
export function dayTitle(day: string, timezone: string, now: Date): string {
  const today = TimeUtils.zonedDateStr(now, timezone);
  const near =
    day === today
      ? 'Сегодня'
      : day === TimeUtils.addDaysStr(today, 1)
        ? 'Завтра'
        : null;
  return near
    ? `${near}, ${calendarDayText(day, timezone, now)}`
    : capitalize(weekdayDayText(day, timezone, now));
}

/** «сб 2 янв», «завтра»: on a button with other days beside it. */
export function dayLabel(day: string, timezone: string, now: Date): string {
  const today = TimeUtils.zonedDateStr(now, timezone);
  if (day === today) return 'сегодня';
  if (day === TimeUtils.addDaysStr(today, 1)) return 'завтра';
  return shortDayText(day);
}

/** «17:00 · Ольга · 45 BYN», «09:00 · 6 мест · 20 BYN». */
export function timeLabel(
  { time, price, staffNames, session }: FreeTime,
  currency: string,
  withStaff: boolean,
): string {
  return [
    time,
    withStaff && !session && staffNames.join(', '),
    session && seatsText(session.seatsLeft),
    moneyText(price, currency),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function seatsText(count: number): string {
  return `${count} ${russianPlural(count, 'место', 'места', 'мест')}`;
}

/** «Центр, ул. Немига, 5». */
export function placeText({
  name,
  address,
}: Pick<BotPlace, 'name' | 'address'>): string {
  return [name, address].filter(Boolean).join(', ');
}
