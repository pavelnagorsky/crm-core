import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  LoyaltyAccountStatus,
  Prisma,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../../domain-events/services/domain-event-inbox.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { CertificateNoticeRow } from '../../../loyalty/constants/certificate-notice.include.js';
import { Sold } from '../../../loyalty/interfaces/sold.interface.js';
import {
  CertificateExpiring,
  CertificateRedeemed,
} from '../../../loyalty/events/loyalty.events.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { certificateValidUntilOf } from '../../../loyalty/rules/certificate-columns.rules.js';
import { formatCertificateCode } from '../../../loyalty/rules/certificate-code.rules.js';
import {
  certificateAmountLabel,
  certificateDayLabel,
  certificateEmailDayLabel,
} from '../../../loyalty-certificates/rules/certificate-notice.rules.js';
import { EmailTemplate } from '../../../notifications/enums/email-template.enum.js';
import { CertificateEmailData } from '../../../notifications/interfaces/certificate-email-data.interface.js';
import { CertificateNotification } from '../../../notifications/messages/certificate.notification.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { ClientNotificationsFacade } from '../../client-notifications.facade.js';
import { CertificateSmsValues } from '../../interfaces/certificate-sms-values.interface.js';
import { CERTIFICATE_NOTICES_QUEUE } from '../constants/loyalty-notices.constants.js';
import { NoticeTarget } from '../interfaces/certificate-notice-target.interface.js';
import { CertificateRedeemedNotice } from '../interfaces/certificate-redeemed-notice.interface.js';
import { CertificateSendResult } from '../interfaces/certificate-send-result.interface.js';

type Expiring = DomainEventData<typeof CertificateExpiring>;

const NONE = { sms: false, email: false } as const;

/**
 * Notices about a gift certificate: the link an administrator sends, the payment with it, and
 * the end of its term. SMS go through the location's connection, emails through Klendo mail
 * from the salon. The automatic ones go only to the client of the certificate, each event once:
 * the mark of the event and the messages commit together.
 */
@Injectable()
@DomainEventSubscriber(CERTIFICATE_NOTICES_QUEUE, { skipsHistory: true })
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
    row: Sold<CertificateNoticeRow>,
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
    // Before the transaction: a connection found broken here is marked, and the refusal does not undo it.
    if (phone && !(await this.smsReady(locationId)))
      throw new AppException(ErrorCode.SMS_NOT_CONNECTED, HttpStatus.CONFLICT);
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
   * a client nothing goes. A failed attempt queues nothing, a redelivered event finds its mark.
   */
  @OnDomainEvent(CertificateRedeemed)
  async onRedeemed(
    message: DomainEventMessage<DomainEventData<typeof CertificateRedeemed>>,
  ): Promise<void> {
    const { accountId, amount, paymentOperationId } = message.data;
    if (!message.locationId) return;
    const locationId = message.locationId;
    const sent = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, CERTIFICATE_NOTICES_QUEUE)))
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
    const row = await this.loyalty.certificateForNotice(notice.accountId, tx);
    if (!row?.client) return NONE;
    return this.notifyClient(
      SmsMessageKind.CERTIFICATE_REDEEMED,
      row,
      notice.locationId,
      new Prisma.Decimal(notice.amount),
      tx,
    );
  }

  /**
   * `CertificateExpiring`: the client learns that the certificate ends with money on it. The
   * expiry job publishes it once per last day (`expiringNoticeFor`); a redelivered event finds
   * its mark here.
   */
  @OnDomainEvent(CertificateExpiring)
  async onExpiring(message: DomainEventMessage<Expiring>): Promise<void> {
    const { accountId } = message.data;
    const sent = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, CERTIFICATE_NOTICES_QUEUE)))
        return null;
      return this.expiring(message.data, tx);
    });
    if (!sent) {
      this.logger.log(
        `certificate expiring notice already handled: accountId=${accountId} eventId=${message.id}`,
      );
      return;
    }
    this.logger.log(
      `certificate expiring notice: accountId=${accountId} sms=${sent.sms} email=${sent.email}`,
    );
  }

  /**
   * The expiring notice from the location the certificate was sold at, with its balance now.
   * Nothing goes when the certificate is no longer ACTIVE, has no client or money left, or its
   * last day moved since the event: the job tells about the new day in its time.
   */
  async expiring(
    event: Expiring,
    tx: Prisma.TransactionClient,
  ): Promise<{ sms: boolean; email: boolean }> {
    const row = await this.loyalty.certificateForNotice(event.accountId, tx);
    if (
      !row?.client ||
      row.status !== LoyaltyAccountStatus.ACTIVE ||
      row.balance.lte(0) ||
      TimeUtils.dateOnlyStr(certificateValidUntilOf(row)) !== event.validUntil
    )
      return NONE;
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
    row: Sold<CertificateNoticeRow>,
    locationId: string,
    amount: Prisma.Decimal,
    tx: Prisma.TransactionClient | undefined,
  ): Promise<{ sms: boolean; email: boolean }> {
    const client = row.client;
    if (!client) return NONE;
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
      (await this.clientNotifications.certificateEmailEnabled(locationId, kind, tx))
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
    row: Sold<CertificateNoticeRow>,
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
    row: Sold<CertificateNoticeRow>,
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
