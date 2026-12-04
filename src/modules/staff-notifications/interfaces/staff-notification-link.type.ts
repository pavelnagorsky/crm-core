import { StaffNotificationBookingLink } from './staff-notification-booking-link.interface.js';
import { StaffNotificationInventoryLink } from './staff-notification-inventory-link.interface.js';
import { StaffNotificationReviewsLink } from './staff-notification-reviews-link.interface.js';
import { StaffNotificationSmsConnectionLink } from './staff-notification-sms-connection-link.interface.js';

/** `StaffNotification.link`: where a click leads, by `type`. */
export type StaffNotificationLink =
  | StaffNotificationBookingLink
  | StaffNotificationReviewsLink
  | StaffNotificationInventoryLink
  | StaffNotificationSmsConnectionLink;
