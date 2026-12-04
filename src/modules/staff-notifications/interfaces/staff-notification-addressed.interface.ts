import { StaffNotificationContent } from './staff-notification-content.interface.js';

/** The row of one recipient. */
export interface StaffNotificationAddressed extends StaffNotificationContent {
  userId: string;
}
