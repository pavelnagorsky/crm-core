import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';

/** What an event tells, before the recipients are known. */
export interface StaffNotificationDraft {
  locationId: string;
  bookingId: string | null;
  reviewId: string | null;
  /** Masters: the «Мои записи» subscription. */
  ownUserIds: string[];
  data: StaffNotificationData;
  link: StaffNotificationLink;
}
