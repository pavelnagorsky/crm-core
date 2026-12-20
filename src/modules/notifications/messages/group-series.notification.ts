import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { GroupSeriesEmailData } from '../interfaces/group-series-email-data.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** One email to a client about a whole series of group sessions: joined, new schedule, ended, left. */
export class GroupSeriesNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.CLIENT;
  readonly emailTemplate = EmailTemplate.GROUP_SERIES;

  constructor(
    private readonly to: string,
    private readonly series: GroupSeriesEmailData,
  ) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.series.locationId };
  }

  toEmail(): ChannelPayload {
    const { variant } = this.series;
    const over = variant === 'SERIES_ENDED' || variant === 'SERIES_LEFT';
    // What no longer takes place needs neither the last day nor who leads it.
    return {
      to: this.to,
      data: { ...this.series, over, endsOn: over ? null : this.series.endsOn },
    };
  }
}
