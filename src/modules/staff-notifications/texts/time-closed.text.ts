import { TimeUtils } from '../../../shared/time/time.utils.js';
import { timeText } from '../../../shared/time/date-text.js';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { StaffNotificationTimeClosedData } from '../interfaces/staff-notification-time-closed-data.interface.js';
import { cardText, instantDay } from './staff-text.format.js';

/** «5 декабря, 14:00-18:00»; over several days «5 декабря, 09:00 - 8 декабря, 18:00». */
export function closedTimeWhen(
  { startAt, endAt }: { startAt: string; endAt: string },
  { timezone, now }: { timezone: string; now: Date },
): string {
  const clock = { timezone, now };
  const start = new Date(startAt);
  const end = new Date(endAt);
  const from = `${instantDay(startAt, clock)}, ${timeText(start, timezone)}`;
  return TimeUtils.zonedDateStr(start, timezone) ===
    TimeUtils.zonedDateStr(end, timezone)
    ? `${from}-${timeText(end, timezone)}`
    : `${from} - ${instantDay(endAt, clock)}, ${timeText(end, timezone)}`;
}

/** «В это время 2 записи». */
export function visitsInsideText(count: number): string {
  return `В это время ${count} ${russianPlural(count, 'запись', 'записи', 'записей')}`;
}

export function timeClosedText(
  data: StaffNotificationTimeClosedData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  return cardText({
    tone: data.closed && data.bookingCount > 0 ? 'check' : 'wait',
    title: data.closed ? 'Время закрыто' : 'Время открыто',
    lines: [
      `${data.staffName} · ${closedTimeWhen(data, context)}`,
      ...(data.repeating ? ['Повторяется по неделям'] : []),
      ...(data.bookingCount > 0 ? [visitsInsideText(data.bookingCount)] : []),
    ],
    place: context.place,
  });
}
