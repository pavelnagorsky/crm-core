import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { EmailTemplate } from '../enums/email-template.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { RequestReplyEmailData } from '../interfaces/request-reply-email-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** An answer to a question; the reply of the person comes to the support mailbox. */
export class RequestReplyNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.REQUEST_REPLY;

  constructor(
    private readonly email: string,
    private readonly reply: RequestReplyEmailData,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return { to: this.email, data: { ...this.reply } };
  }
}
