import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffClientWaitingNotificationData } from '../interfaces/staff-client-waiting-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells the people who lead the bookings of a location that a client of its bot waits for an answer. */
export class StaffClientWaitingNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_CLIENT_WAITING;

  constructor(private readonly data: StaffClientWaitingNotificationData) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.data.locationId };
  }

  toEmail(): ChannelPayload {
    const { recipientEmail, ...data } = this.data;
    return { to: recipientEmail, data };
  }
}
