import { StaffNotificationData } from './staff-notification-data.type.js';
import { StaffNotificationLink } from './staff-notification-link.type.js';

/** What one recipient reads and where a click leads. */
export interface StaffNotificationContent {
  data: StaffNotificationData;
  link: StaffNotificationLink;
}
