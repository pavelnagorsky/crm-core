import { NotificationAudience } from '../enums/notification-audience.enum.js';
import { CertificateEmailData } from '../interfaces/certificate-email-data.interface.js';
import { CertificateEmailTemplate } from '../interfaces/certificate-email-template.interface.js';
import { ChannelPayload } from '../interfaces/channel-payload.interface.js';
import { EmailReference } from '../interfaces/email-reference.interface.js';
import { HasEmailChannel } from '../interfaces/has-email-channel.interface.js';
import { AbstractNotification } from './abstract.notification.js';

/**
 * An email about a gift certificate to its client or to an address typed by an administrator:
 * the link, a payment with it, the end of its term. From the salon, no Reply-To.
 */
export class CertificateNotification
  extends AbstractNotification
  implements HasEmailChannel
{
  readonly audience = NotificationAudience.CLIENT;

  constructor(
    readonly emailTemplate: CertificateEmailTemplate,
    private readonly to: string,
    private readonly certificate: CertificateEmailData,
  ) {
    super();
  }

  override reference(): EmailReference {
    return { locationId: this.certificate.locationId };
  }

  toEmail(): ChannelPayload {
    const { validAtLocations, ...rest } = this.certificate;
    return {
      to: this.to,
      data: {
        ...rest,
        validAt: validAtLocations?.join(', ') ?? null,
      },
    };
  }
}
