import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells a person that a Telegram was connected to their user: a stranger's one is noticed and disconnected at once. */
export class TelegramConnectedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.TELEGRAM_CONNECTED;

  constructor(
    private readonly email: string,
    /** «Ольга (@olga)». */
    private readonly account: string,
    private readonly actionLink: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return {
      to: this.email,
      data: { account: this.account, actionLink: this.actionLink },
    };
  }
}
