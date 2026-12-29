import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IMailerConfig } from '../../../../config/interfaces/mailer-config.interface.js';
import { AccessService } from '../../../access/services/access.service.js';
import { SubscriptionEmailData } from '../../../notifications/interfaces/subscription-email-data.interface.js';
import { UserService } from '../../../user/services/user.service.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { MailRecipient } from '../../interfaces/mail-recipient.interface.js';
import { SubscriptionNotificationFactory } from '../../interfaces/subscription-notification-factory.type.js';

/** Who gets billing emails and what each of them gets: one notification per recipient. */
@Injectable()
export class BillingMailSender {
  private readonly supportEmail: string;

  constructor(
    private readonly accessService: AccessService,
    private readonly users: UserService,
    config: ConfigService,
  ) {
    this.supportEmail =
      config.getOrThrow<IMailerConfig>('emailConfig').supportEmail;
  }

  /** Klendo itself: the support mailbox. */
  admins(): MailRecipient[] {
    return [{ email: this.supportEmail, firstName: null }];
  }

  /** Owners with a confirmed email, at the moment of sending (plan section 9.3). */
  async owners(brandId: string): Promise<MailRecipient[]> {
    const owners = await this.accessService.findOwnerIdsByBrands([brandId]);
    return this.people(owners.get(brandId) ?? []);
  }

  /** Those of them who have a confirmed email. */
  async people(ids: string[]): Promise<MailRecipient[]> {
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
