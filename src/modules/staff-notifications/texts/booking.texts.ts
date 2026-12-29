import { dateTimeText } from '../../../shared/time/date-text.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationBookingData } from '../interfaces/staff-notification-booking-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import {
  cardText,
  instantDay,
  performerRows,
  visitLines,
  visitWhen,
} from './staff-text.format.js';

type Data = StaffNotificationBookingData;
type Context = StaffNotificationTextContext;

export const bookingCreatedText = (data: Data, context: Context) =>
  visitText(
    'good',
    data.viaBot ? 'Новая запись из Telegram' : 'Новая запись',
    data,
    context,
  );

export const bookingRequestedText = (data: Data, context: Context) =>
  visitText(
    'wait',
    data.viaBot ? 'Из Telegram, ждёт подтверждения' : 'Ждёт подтверждения',
    data,
    context,
  );

/** The time of a request passed and nobody answered. */
export const bookingExpiredText = (data: Data, context: Context) =>
  visitText('bad', 'Заявка без ответа', data, context);

export const bookingConfirmedText = (data: Data, context: Context) =>
  visitText('good', 'Подтверждена', data, context);

export const bookingNoShowText = (data: Data, context: Context) =>
  visitText('check', 'Неявка', data, context);

export const waitlistEnrolledText = (data: Data, context: Context) =>
  visitText('good', 'Запись из листа ожидания', data, context);

export const bookingLateText = (data: Data, context: Context) =>
  visitText(
    'wait',
    `Клиент задержится на ${data.lateMinutes ?? 0} мин`,
    data,
    context,
  );

export const bookingUnassignedText = (data: Data, context: Context) =>
  visitText('bad', 'Запись снята с вас', data, context);

export const bookingCancelledText = (data: Data, context: Context) =>
  visitText(
    'bad',
    context.byClient ? 'Отменена клиентом' : 'Отменена',
    data,
    context,
  );

/** A move names both times; any other change shows the visit as it is now. */
export function bookingChangedText(
  data: Data,
  context: Context,
): TelegramCardText {
  const { previousStartAt, startAt } = data;
  if (!previousStartAt || previousStartAt === startAt)
    return visitText(
      'good',
      context.byClient ? 'Изменена клиентом' : 'Изменена',
      data,
      context,
    );
  const awaits = data.awaitsConfirmation === true;
  const at = (iso: string) =>
    dateTimeText(new Date(iso), context.timezone, context.now);
  return cardText({
    tone: awaits ? 'wait' : 'good',
    title: awaits
      ? 'Перенесена клиентом, ждёт подтверждения'
      : context.byClient
        ? 'Перенесена клиентом'
        : 'Перенесена',
    subject: data.clientName,
    changes: [
      { label: 'Было', value: at(previousStartAt) },
      { label: awaits ? 'Станет' : 'Стало', value: at(startAt) },
      ...performerRows(data, context),
    ],
    lines: data.serviceTitle ? [data.serviceTitle] : [],
    place: context.place,
  });
}

/** The abonement of a regular guest covers no more classes: the next one is paid. */
export function memberAbonementEndedText(
  data: Data,
  context: Context,
): TelegramCardText {
  return cardText({
    tone: 'wait',
    title: 'Абонемент кончился',
    subject: data.clientName,
    lines: [
      `С ${instantDay(data.startAt, context)} ${data.serviceTitle ?? 'занятие'} по обычной цене`,
    ],
    place: context.place,
  });
}

function visitText(
  tone: TelegramCardText['tone'],
  title: string,
  data: Data,
  context: Context,
): TelegramCardText {
  return cardText({
    tone,
    title,
    subject: data.clientName,
    when: visitWhen(data, context),
    lines: visitLines(data, context),
    place: context.place,
  });
}
