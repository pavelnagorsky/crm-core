import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';
import { EmailTemplate } from '../enums/email-template.enum.js';

/** Goes to the old address: a stranger's change is noticed. */
export class EmailChangedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.EMAIL_CHANGED;

  constructor(
    private readonly oldEmail: string,
    private readonly newEmail: string,
    private readonly supportEmail: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return {
      to: this.oldEmail,
      data: { newEmail: this.newEmail, supportEmail: this.supportEmail },
    };
  }
}
