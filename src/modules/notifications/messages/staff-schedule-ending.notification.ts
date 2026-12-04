import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffScheduleEndingNotificationData } from '../interfaces/staff-schedule-ending-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells who changes the schedule, or the master, that a schedule ends in 7 days. */
export class StaffScheduleEndingNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_SCHEDULE_ENDING;

  constructor(private readonly data: StaffScheduleEndingNotificationData) {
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
