import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { STAFF_SCHEDULE_EMAIL_NAMES } from '../constants/staff-notification-summary.constants.js';
import { StaffNotificationScheduleEndingData } from '../interfaces/staff-notification-schedule-ending-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { calendarDay, cardText, withMore } from './staff-text.format.js';

/** The reader's own schedule, or the masters whose last shift is near. */
export function scheduleEndingText(
  { staff, own }: StaffNotificationScheduleEndingData,
  context: StaffNotificationTextContext,
): TelegramCardText {
  if (own)
    return cardText({
      tone: 'wait',
      title: 'Ваш график заканчивается',
      lines: [
        ...staff
          .slice(0, 1)
          .map(
            ({ lastShiftDay }) =>
              `Последняя смена ${calendarDay(lastShiftDay, context)}`,
          ),
        'Попросите продлить график',
      ],
      place: context.place,
    });
  const shown = staff
    .slice(0, STAFF_SCHEDULE_EMAIL_NAMES)
    .map((row) => `${row.name} - ${calendarDay(row.lastShiftDay, context)}`);
  return cardText({
    tone: 'wait',
    title: 'Заканчивается график',
    lines: shown.length ? [withMore(shown, staff.length)] : [],
    place: context.place,
  });
}
