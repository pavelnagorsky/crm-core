import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';
import { EmailTemplate } from '../enums/email-template.enum.js';

/** The code goes to the new address: it proves that the person reads it. */
export class NewEmailCodeNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.NEW_EMAIL_CODE;

  constructor(
    private readonly email: string,
    private readonly code: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return { to: this.email, data: { code: this.code } };
  }
}
