import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';
import { LeadTimeBucket } from '../../enums/lead-time-bucket.enum.js';
import { SourcesFunnelStep } from '../enums/sources-funnel-step.enum.js';

/** Who made the bookings, as the «Как записываются» card names them. */
export const BOOKING_CHANNEL_LABELS: Record<BookingReportChannel, string> = {
  [BookingReportChannel.PUBLIC_PAGE]: 'Страница записи',
  [BookingReportChannel.WIDGET]: 'Виджет на сайте',
  [BookingReportChannel.BOT]: 'Бот в Telegram',
  [BookingReportChannel.ADMIN]: 'Администратор',
  [BookingReportChannel.STAFF]: 'Сотрудник',
};

/** How far ahead visits are booked, as the «За сколько дней записываются» card names it. */
export const LEAD_TIME_LABELS: Record<LeadTimeBucket, string> = {
  [LeadTimeBucket.SAME_DAY]: 'В тот же день',
  [LeadTimeBucket.D1_2]: 'За 1-2 дня',
  [LeadTimeBucket.D3_7]: 'За 3-7 дней',
  [LeadTimeBucket.OVER_7]: 'Больше чем за 7 дней',
};

/** Steps of the «Путь к записи» funnel. */
export const FUNNEL_STEP_LABELS: Record<SourcesFunnelStep, string> = {
  [SourcesFunnelStep.PAGE_VIEW]: 'Открыли страницу записи',
  [SourcesFunnelStep.SERVICE_SELECT]: 'Выбрали услугу',
  [SourcesFunnelStep.SLOT_SELECT]: 'Выбрали время',
  [SourcesFunnelStep.BOOKED]: 'Записались',
  [SourcesFunnelStep.CAME]: 'Пришли',
};
