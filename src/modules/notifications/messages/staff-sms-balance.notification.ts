import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffSmsBalanceNotificationData } from '../interfaces/staff-sms-balance-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells who manages the SMS connection that the balance lasts fewer than 7 days. */
export class StaffSmsBalanceNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_SMS_BALANCE_LOW;

  constructor(private readonly data: StaffSmsBalanceNotificationData) {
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
