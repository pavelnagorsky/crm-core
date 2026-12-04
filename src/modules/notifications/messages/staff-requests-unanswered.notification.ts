import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffRequestsUnansweredNotificationData } from '../interfaces/staff-requests-unanswered-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells the masters and the location followers that requests of the day got no answer. */
export class StaffRequestsUnansweredNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_REQUESTS_UNANSWERED;

  constructor(private readonly data: StaffRequestsUnansweredNotificationData) {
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
