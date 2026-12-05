import { HasEmailChannel } from '../../notifications/interfaces/has-email-channel.interface.js';
import { AbstractNotification } from '../../notifications/messages/abstract.notification.js';

/** One billing email to one recipient, ready for the email queue. */
export type BillingEmail = AbstractNotification & HasEmailChannel;
