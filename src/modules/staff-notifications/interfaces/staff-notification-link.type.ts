import { StaffNotificationAbonementsLink } from './staff-notification-abonements-link.interface.js';
import { StaffNotificationBillingLink } from './staff-notification-billing-link.interface.js';
import { StaffNotificationBookingLink } from './staff-notification-booking-link.interface.js';
import { StaffNotificationCalendarDayLink } from './staff-notification-calendar-day-link.interface.js';
import { StaffNotificationCertificatesLink } from './staff-notification-certificates-link.interface.js';
import { StaffNotificationClientBotLink } from './staff-notification-client-bot-link.interface.js';
import { StaffNotificationClientDialogLink } from './staff-notification-client-dialog-link.interface.js';
import { StaffNotificationInventoryDocumentLink } from './staff-notification-inventory-document-link.interface.js';
import { StaffNotificationInventoryLink } from './staff-notification-inventory-link.interface.js';
import { StaffNotificationReviewsLink } from './staff-notification-reviews-link.interface.js';
import { StaffNotificationSmsConnectionLink } from './staff-notification-sms-connection-link.interface.js';
import { StaffNotificationStaffScheduleLink } from './staff-notification-staff-schedule-link.interface.js';
import { StaffNotificationTeamMemberLink } from './staff-notification-team-member-link.interface.js';

/** `StaffNotification.link`: where a click leads, by `type`. */
export type StaffNotificationLink =
  | StaffNotificationBookingLink
  | StaffNotificationReviewsLink
  | StaffNotificationInventoryLink
  | StaffNotificationSmsConnectionLink
  | StaffNotificationBillingLink
  | StaffNotificationCalendarDayLink
  | StaffNotificationStaffScheduleLink
  | StaffNotificationInventoryDocumentLink
  | StaffNotificationTeamMemberLink
  | StaffNotificationCertificatesLink
  | StaffNotificationClientDialogLink
  | StaffNotificationClientBotLink
  | StaffNotificationAbonementsLink;
