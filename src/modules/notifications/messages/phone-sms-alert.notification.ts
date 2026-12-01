import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { PhoneSmsAlert } from '../enums/phone-sms-alert.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells Klendo support that SMS codes fail or are about to. */
export class PhoneSmsAlertNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.PHONE_SMS_ALERT;

  constructor(
    private readonly email: string,
    private readonly kind: PhoneSmsAlert,
    private readonly details: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return {
      to: this.email,
      data: { kind: this.kind, details: this.details },
    };
  }
}
