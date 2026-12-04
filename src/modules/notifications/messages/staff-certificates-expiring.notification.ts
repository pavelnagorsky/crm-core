import { EmailTemplate } from '../enums/email-template.enum.js';
import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { StaffCertificatesExpiringNotificationData } from '../interfaces/staff-certificates-expiring-notification-data.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/** Tells who sees the certificates that the ones sold by the location expire in 14 days. */
export class StaffCertificatesExpiringNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.ACCOUNT;
  readonly emailTemplate = EmailTemplate.STAFF_CERTIFICATES_EXPIRING;

  constructor(
    private readonly data: StaffCertificatesExpiringNotificationData,
  ) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.data.locationId };
  }

  toEmail(): ChannelPayload {
    const { recipientEmail, ...data } = this.data;
    return { to: recipientEmail, data };
  }
}
