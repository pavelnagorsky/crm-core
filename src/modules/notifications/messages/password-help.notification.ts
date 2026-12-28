import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Sent by the platform administrator: a link to the password reset page, no code. */
export class PasswordHelpNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.PASSWORD_HELP;

  constructor(
    private readonly email: string,
    private readonly link: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return { to: this.email, data: { link: this.link } };
  }
}
