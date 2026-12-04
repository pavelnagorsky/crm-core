import { HasEmailChannel } from '../../notifications/interfaces/has-email-channel.interface.js';
import { AbstractNotification } from '../../notifications/messages/abstract.notification.js';

/** An email the delivery queues with the notification. */
export type StaffNotificationEmailMessage = AbstractNotification &
  HasEmailChannel;
