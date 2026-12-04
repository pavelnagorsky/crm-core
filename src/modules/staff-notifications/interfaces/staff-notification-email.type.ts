import { StaffNotificationEmailContext } from './staff-notification-email-context.interface.js';
import { StaffNotificationEmailMessage } from './staff-notification-email-message.type.js';

/** Builds the email of a notification; null when there is nothing to send (no visit to show). */
export type StaffNotificationEmail = (
  context: StaffNotificationEmailContext,
) => StaffNotificationEmailMessage | null;
