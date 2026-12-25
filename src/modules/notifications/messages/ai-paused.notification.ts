import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { AiPausedNotificationData } from '../interfaces/ai-paused-notification-data.interface.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells Klendo that a feature of the AI cost as much as a day may cost and is paused for everybody. */
export class AiPausedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.AI_PAUSED;

  constructor(private readonly data: AiPausedNotificationData) {
    super();
  }

  toEmail(): ChannelPayload {
    const { recipientEmail, ...data } = this.data;
    return { to: recipientEmail, data };
  }
}
