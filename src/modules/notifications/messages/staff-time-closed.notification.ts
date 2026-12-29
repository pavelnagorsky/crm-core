import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffTimeClosedNotificationData } from '../interfaces/staff-time-closed-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells those who manage the closed time of a location that a master closed or opened their own. */
export class StaffTimeClosedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_TIME_CLOSED;

  constructor(private readonly data: StaffTimeClosedNotificationData) {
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
