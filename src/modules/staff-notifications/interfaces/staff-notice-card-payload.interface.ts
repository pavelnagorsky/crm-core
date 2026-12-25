import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';

/** `TelegramCard.payload` of a notification: enough to draw it when its row is gone. */
export interface StaffNoticeCardPayload {
  /** The row of the bell, opened by the link of the card; null when the person has the bell off. */
  notificationId: string | null;
  /** The person asked for the card themselves: «Ответить на заявки». */
  onRequest: boolean;
  /** The definition of the notification is found by it and the kind of the data. */
  coalesce: boolean;
  byClient: boolean;
  data: StaffNotificationData;
  link: StaffNotificationLink;
  reviewId: string | null;
}
