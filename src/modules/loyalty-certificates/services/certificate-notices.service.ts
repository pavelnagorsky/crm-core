import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { Injectable, Logger } from '@nestjs/common';
import {
  LoyaltyAccountStatus,
  Prisma,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { CertificateSmsValues } from '../../client-notifications/interfaces/certificate-sms-values.interface.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { LocationService } from '../../location/services/location.service.js';
import { CertificateRedeemed } from '../../loyalty/events/loyalty.events.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { EmailTemplate } from '../../notifications/enums/email-template.enum.js';
import { CertificateEmailData } from '../../notifications/interfaces/certificate-email-data.interface.js';
import { CertificateNotification } from '../../notifications/messages/certificate.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { CERTIFICATE_ROW_INCLUDE } from '../constants/certificate-row.include.js';
import { CERTIFICATE_EVENTS_QUEUE } from '../constants/loyalty-certificates.constants.js';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';
import { CertificateSendResult } from '../interfaces/certificate-send-result.interface.js';
import {
  certificateAmountLabel,
  certificateDayLabel,
  certificateEmailDayLabel,
} from '../rules/certificate-notice.rules.js';
import { NoticeTarget } from '../interfaces/certificate-notice-target.interface.js';
import { CertificateRedeemedNotice } from '../interfaces/certificate-redeemed-notice.interface.js';

/**
 * Notices about a gift certificate: the link an administrator sends, the payment with it, and
 * the end of its term. SMS go through the location's connection, emails through Klendo mail
 * from the salon. The automatic ones go only to the client of the certificate.
 */
@Injectable()
@DomainEventSubscriber(CERTIFICATE_EVENTS_QUEUE)
export class CertificateNoticesService {
  private readonly logger = new Logger(CertificateNoticesService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly notifications: NotificationsService,
    private readonly locations: LocationService,
    private readonly inbox: DomainEventInbox,
  ) {}

  /** SMS can go from the location: the send window shows the phone field only then. */
  smsReady(locationId: string): Promise<boolean> {
    return this.clientNotifications.smsReady(locationId);
  }

  /**
   * The link to the typed phone and address, from the location. Both channels are queued in one
   * transaction: SMS not connected (409 SMS_NOT_CONNECTED) queues nothing, the email too.
   */
  async sendLink(
    row: CertificateRow,
    locationId: string,
    contacts: { phone?: string | null; email?: string | null },
  ): Promise<CertificateSendResult> {
    const phone = contacts.phone?.trim() || null;
    const email = contacts.email?.trim() || null;
    const client = row.client;
    const data = await this.emailData(
      row,
      locationId,
      row.initialAmount,
      row.balance,
      client && email && client.email?.toLowerCase() === email.toLowerCase()
        ? client.firstName
        : null,
    );
    const values = this.smsValues(row, row.initialAmount, row.balance);
    return this.db.$transaction(async (tx) => {
      const sms = phone
        ? await this.clientNotifications.queueCertificateSms(
            {
              kind: SmsMessageKind.CERTIFICATE_LINK,
              accountId: row.id,
              locationId,
              phone,
              clientName:
                client && client.phone === phone
                  ? `${client.firstName} ${client.lastName}`.trim()
                  : null,
              values,
            },
            tx,
          )
        : null;
      const message = email
        ? await this.notifications.enqueue(
            new CertificateNotification(
              EmailTemplate.CERTIFICATE_LINK,
              email,
              data,
            ),
            tx,
          )
        : null;
      return { sms, emailId: message?.id ?? null };
    });
  }

  /**
   * `CertificateRedeemed`: the client of the certificate learns that a payment spent it. Without
   * a client nothing goes. The mark of the event, the SMS and the email commit together: a failed
   * attempt queues nothing, and a redelivered event finds its mark and sends nothing twice.
   */
  @OnDomainEvent(CertificateRedeemed)
  async onRedeemed(
    message: DomainEventMessage<DomainEventData<typeof CertificateRedeemed>>,
  ): Promise<void> {
    const { accountId, amount, paymentOperationId } = message.data;
    if (!message.locationId) return;
    const locationId = message.locationId;
    const sent = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, CERTIFICATE_EVENTS_QUEUE)))
        return null;
      return this.redeemed({ accountId, amount, locationId }, tx);
    });
    if (!sent) {
      this.logger.log(
        `certificate redeemed notice already handled: accountId=${accountId} eventId=${message.id}`,
      );
      return;
    }
    this.logger.log(
      `certificate redeemed notice: accountId=${accountId} operationId=${paymentOperationId} sms=${sent.sms} email=${sent.email}`,
    );
  }

  /** The redeemed notice by every channel that is on; which channels went. */
  async redeemed(
    notice: CertificateRedeemedNotice,
    tx?: Prisma.TransactionClient,
  ): Promise<{ sms: boolean; email: boolean }> {
    const row = await (tx ?? this.db).loyaltyAccount.findUnique({
      where: { id: notice.accountId },
      include: CERTIFICATE_ROW_INCLUDE,
    });
    if (!row?.client) return { sms: false, email: false };
    return this.notifyClient(
      SmsMessageKind.CERTIFICATE_REDEEMED,
      row,
      notice.locationId,
      new Prisma.Decimal(notice.amount),
      tx,
    );
  }

  /**
   * The expiring notice to the client of the certificate from the location it was sold at, once
   * per certificate: the mark is the SMS or the email logged for it. Inside `tx` the messages are
   * queued only if the transaction commits. Which channels went.
   */
  async expiring(
    row: CertificateRow,
    tx: Prisma.TransactionClient,
  ): Promise<{ sms: boolean; email: boolean }> {
    const none = { sms: false, email: false };
    if (!row.client || row.status !== LoyaltyAccountStatus.ACTIVE) return none;
    const [smsSent, emailSent] = await Promise.all([
      this.clientNotifications.hasCertificateSms(
        row.id,
        SmsMessageKind.CERTIFICATE_EXPIRING,
        tx,
      ),
      this.notifications.hasCertificateEmail(
        row.id,
        EmailTemplate.CERTIFICATE_EXPIRING,
        tx,
      ),
    ]);
    if (smsSent || emailSent) return none;
    return this.notifyClient(
      SmsMessageKind.CERTIFICATE_EXPIRING,
      row,
      row.soldLocationId,
      row.balance,
      tx,
    );
  }

  /** The automatic notice of a kind to the client by SMS and email, each only if its switch is on. */
  private async notifyClient(
    kind: 'CERTIFICATE_REDEEMED' | 'CERTIFICATE_EXPIRING',
    row: CertificateRow,
    locationId: string,
    amount: Prisma.Decimal,
    tx: Prisma.TransactionClient | undefined,
  ): Promise<{ sms: boolean; email: boolean }> {
    const client = row.client;
    if (!client) return { sms: false, email: false };
    const target: NoticeTarget = {
      phone: client.phone,
      email: client.email,
      clientFirstName: client.firstName,
      clientName: `${client.firstName} ${client.lastName}`.trim(),
      locationId,
    };
    const sms: SmsMessage | null = target.phone
      ? await this.clientNotifications.queueCertificateSms(
          {
            kind,
            accountId: row.id,
            locationId,
            phone: target.phone,
            clientName: target.clientName,
            values: this.smsValues(row, amount, row.balance),
          },
          tx,
        )
      : null;
    let email = false;
    if (
      target.email &&
      (await this.clientNotifications.certificateEmailEnabled(locationId, kind))
    ) {
      const template =
        kind === SmsMessageKind.CERTIFICATE_REDEEMED
          ? EmailTemplate.CERTIFICATE_REDEEMED
          : EmailTemplate.CERTIFICATE_EXPIRING;
      await this.notifications.enqueue(
        new CertificateNotification(
          template,
          target.email,
          await this.emailData(
            row,
            locationId,
            amount,
            row.balance,
            target.clientFirstName,
          ),
        ),
        tx,
      );
      email = true;
    }
    return { sms: sms !== null, email };
  }

  private smsValues(
    row: CertificateRow,
    amount: Prisma.Decimal,
    balance: Prisma.Decimal,
  ): CertificateSmsValues {
    return {
      amount: certificateAmountLabel(amount, row.currency),
      balance: certificateAmountLabel(balance, row.currency),
      validUntil: certificateDayLabel(certificateValidUntilOf(row)),
      code: formatCertificateCode(row.code ?? ''),
      link: this.loyalty.publicUrl(row.publicToken ?? ''),
    };
  }

  private async emailData(
    row: CertificateRow,
    locationId: string,
    amount: Prisma.Decimal,
    balance: Prisma.Decimal,
    recipientFirstName: string | null,
  ): Promise<CertificateEmailData> {
    const values = this.smsValues(row, amount, balance);
    return {
      locationId,
      accountId: row.id,
      recipientFirstName,
      certificateName: row.name,
      amount: values.amount,
      balance: values.balance,
      usedUp: balance.lte(0),
      validUntil: certificateEmailDayLabel(certificateValidUntilOf(row)),
      code: values.code,
      link: values.link,
      validAtLocations: row.allLocations
        ? null
        : [
            ...(
              await this.locations.findNames(
                row.locations.map((location) => location.locationId),
              )
            ).values(),
          ].sort((a, b) => a.localeCompare(b)),
    };
  }
}
