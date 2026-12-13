import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { BonusEmailData } from '../interfaces/bonus-email-data.interface.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** A bonus or level email to the client. From the salon, no Reply-To. */
export class BonusNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.CLIENT;

  constructor(
    readonly emailTemplate:
      | EmailTemplate.BONUS_EARNED
      | EmailTemplate.BONUS_REFERRAL
      | EmailTemplate.BONUS_EXPIRING
      | EmailTemplate.LEVEL_UP
      | EmailTemplate.LEVEL_EXPIRING,
    private readonly to: string,
    private readonly bonus: BonusEmailData,
  ) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.bonus.locationId };
  }

  toEmail(): ChannelPayload {
    return { to: this.to, data: { ...this.bonus } };
  }
}
