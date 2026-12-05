import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffAbonementsExpiringNotificationData } from '../interfaces/staff-abonements-expiring-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells who sees the abonements that the ones sold by the location expire in 14 days. */
export class StaffAbonementsExpiringNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_ABONEMENTS_EXPIRING;

  constructor(private readonly data: StaffAbonementsExpiringNotificationData) {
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
