import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/**
 * Tells a platform admin that an AI agent got access to the whole platform on their account: a stolen cabinet session
 * cannot become an unnoticed lasting access.
 */
export class AiPlatformConnectedNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.AI_PLATFORM_CONNECTED;

  constructor(
    private readonly email: string,
    private readonly clientName: string,
    private readonly connectedAt: Date,
    private readonly timezone: string,
    private readonly actionLink: string,
  ) {
    super();
  }

  toEmail(): ChannelPayload {
    return {
      to: this.email,
      data: {
        clientName: this.clientName,
        connectedAt: this.connectedAt,
        timezone: this.timezone,
        actionLink: this.actionLink,
      },
    };
  }
}
