import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { AbonementEmailData } from '../interfaces/abonement-email-data.interface.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** The email to the client of an abonement whose term ends soon. From the salon, no Reply-To. */
export class AbonementNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.CLIENT;
  readonly emailTemplate = EmailTemplate.ABONEMENT_EXPIRING;

  constructor(
    private readonly to: string,
    private readonly abonement: AbonementEmailData,
  ) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.abonement.locationId };
  }

  toEmail(): ChannelPayload {
    const { validAtLocations, ...rest } = this.abonement;
    return {
      to: this.to,
      data: { ...rest, validAt: validAtLocations.join(', ') },
    };
  }
}
