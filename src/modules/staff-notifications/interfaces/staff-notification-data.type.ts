import { StaffNotificationAiData } from './staff-notification-ai-data.interface.js';
import { StaffNotificationBookingData } from './staff-notification-booking-data.interface.js';
import { StaffNotificationAbonementsData } from './staff-notification-abonements-data.interface.js';
import { StaffNotificationCertificatesData } from './staff-notification-certificates-data.interface.js';
import { StaffNotificationClientBotData } from './staff-notification-client-bot-data.interface.js';
import { StaffNotificationClientWaitingData } from './staff-notification-client-waiting-data.interface.js';
import { StaffNotificationInvitationData } from './staff-notification-invitation-data.interface.js';
import { StaffNotificationLowStockData } from './staff-notification-low-stock-data.interface.js';
import { StaffNotificationReviewData } from './staff-notification-review-data.interface.js';
import { StaffNotificationScheduleEndingData } from './staff-notification-schedule-ending-data.interface.js';
import { StaffNotificationSmsBalanceData } from './staff-notification-sms-balance-data.interface.js';
import { StaffNotificationSmsFailedData } from './staff-notification-sms-failed-data.interface.js';
import { StaffNotificationSmsServiceData } from './staff-notification-sms-service-data.interface.js';
import { StaffNotificationSubscriptionData } from './staff-notification-subscription-data.interface.js';
import { StaffNotificationTimeClosedData } from './staff-notification-time-closed-data.interface.js';
import { StaffNotificationTransferData } from './staff-notification-transfer-data.interface.js';
import { StaffNotificationRequestsUnansweredData } from './staff-notification-requests-unanswered-data.interface.js';

/** `StaffNotification.payload` of a delivered row: the text data by `kind`. */
export type StaffNotificationData =
  | StaffNotificationBookingData
  | StaffNotificationReviewData
  | StaffNotificationSmsFailedData
  | StaffNotificationSmsServiceData
  | StaffNotificationLowStockData
  | StaffNotificationSubscriptionData
  | StaffNotificationAiData
  | StaffNotificationRequestsUnansweredData
  | StaffNotificationScheduleEndingData
  | StaffNotificationSmsBalanceData
  | StaffNotificationTransferData
  | StaffNotificationInvitationData
  | StaffNotificationCertificatesData
  | StaffNotificationAbonementsData
  | StaffNotificationClientWaitingData
  | StaffNotificationClientBotData
  | StaffNotificationTimeClosedData;
