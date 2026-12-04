import { StaffNotificationBookingData } from './staff-notification-booking-data.interface.js';
import { StaffNotificationLowStockData } from './staff-notification-low-stock-data.interface.js';
import { StaffNotificationReviewData } from './staff-notification-review-data.interface.js';
import { StaffNotificationSmsFailedData } from './staff-notification-sms-failed-data.interface.js';
import { StaffNotificationSmsServiceData } from './staff-notification-sms-service-data.interface.js';

/** `StaffNotification.payload` of a delivered row: the text data by `kind`. */
export type StaffNotificationData =
  | StaffNotificationBookingData
  | StaffNotificationReviewData
  | StaffNotificationSmsFailedData
  | StaffNotificationSmsServiceData
  | StaffNotificationLowStockData;
