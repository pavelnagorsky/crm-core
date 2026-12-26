import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffWeekSummaryNotificationData } from '../interfaces/staff-week-summary-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** «Итоги недели»: the past week of the brand for a person who sees its analytics. */
export class StaffWeekSummaryNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_WEEK_SUMMARY;

  constructor(private readonly data: StaffWeekSummaryNotificationData) {
    super();
  }

  override reference(): EmailReference {
    return { brandId: this.data.brandId, locationId: this.data.locationId };
  }

  toEmail(): ChannelPayload {
    const { recipientEmail, ...data } = this.data;
    return { to: recipientEmail, data };
  }
}
