import { SmsMessageKind } from '@prisma/client';
import { SmsSeriesKind } from '../../interfaces/sms-series-kind.interface.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { SeriesMessageKind } from '../interfaces/visit-message-kind.type.js';

export const SERIES_MESSAGE_KINDS: Readonly<
  Record<SmsSeriesKind, SeriesMessageKind>
> = {
  [SmsMessageKind.SERIES_ENROLLED]: BookingMessageKind.SERIES_ENROLLED,
  [SmsMessageKind.SERIES_CHANGED]: BookingMessageKind.SERIES_CHANGED,
  [SmsMessageKind.SERIES_ENDED]: BookingMessageKind.SERIES_ENDED,
  [SmsMessageKind.SERIES_LEFT]: BookingMessageKind.SERIES_LEFT,
};
