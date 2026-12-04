import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { StaffNoticeProduct } from './staff-notice-product.interface.js';

/** `StaffNotification.payload`: the text data as of the event, dates as ISO. */
export interface StaffNotificationPayload {
  clientName: string | null;
  serviceTitle: string | null;
  staffName: string | null;
  startAt: string | null;
  endAt: string | null;
  previousStartAt: string | null;
  rating: number | null;
  smsKind: SmsMessageKind | null;
  /** SMS_SERVICE_FAILED: the service and why it refuses. */
  smsProvider: SmsProviderKind | null;
  smsError: SmsServiceError | null;
  /** LOW_STOCK: the products of one stock operation, by name; absent in rows of other events. */
  products?: StaffNoticeProduct[];
}
