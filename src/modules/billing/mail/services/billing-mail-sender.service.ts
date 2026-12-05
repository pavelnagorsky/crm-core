import { Injectable } from '@nestjs/common';
import { AccessService } from '../../../access/services/access.service.js';
import { SubscriptionEmailData } from '../../../notifications/interfaces/subscription-email-data.interface.js';
import { UserService } from '../../../user/services/user.service.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { MailRecipient } from '../../interfaces/mail-recipient.interface.js';
import { SubscriptionNotificationFactory } from '../../interfaces/subscription-notification-factory.type.js';

/** Who gets billing emails and what each of them gets: one notification per recipient. */
@Injectable()
export class BillingMailSender {
  constructor(
    private readonly accessService: AccessService,
    private readonly users: UserService,
  ) {}

  /** Owners with a confirmed email, at the moment of sending (plan section 9.3). */
  async owners(brandId: string): Promise<MailRecipient[]> {
    const ids =
      (await this.accessService.findOwnerIdsByBrands([brandId])).get(brandId) ??
      [];
    const contacts = await this.users.findVerifiedContacts(ids);
    return contacts
      .filter((c): c is typeof c & { email: string } => !!c.email)
      .map((c) => ({ email: c.email, firstName: c.firstName }));
  }

  build(
    recipients: MailRecipient[],
    data: SubscriptionEmailData,
    create: SubscriptionNotificationFactory,
  ): BillingEmail[] {
    return recipients.map((recipient) =>
      create(recipient.email, {
        ...data,
        recipientFirstName: recipient.firstName,
      }),
    );
  }
}
