import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoyaltyAccountStatus, Prisma, SmsMessage } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import {
  shortLinkHost,
  shortLinkOrigin,
} from '../../client-notifications/rules/sms-link.rules.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { AbonementNoticeRow } from '../../loyalty/constants/abonement-public.include.js';
import { abonementLocationIds } from '../../loyalty/rules/public-abonement.rules.js';
import { AbonementPublicReadsService } from '../../loyalty/services/abonement-public-reads.service.js';
import {
  certificateDayLabel,
  certificateEmailDayLabel,
} from '../../loyalty-certificates/rules/certificate-notice.rules.js';
import { AbonementExpiring } from '../../loyalty-abonements/events/abonement.events.js';
import { AbonementNotification } from '../../notifications/messages/abonement.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import {
  ABONEMENT_NOTICES_QUEUE,
  BOOKING_PAGE_PATH,
} from '../constants/abonement-notices.constants.js';
import {
  abonementVisitsLabel,
  bookingPageLink,
} from '../rules/abonement-notice.rules.js';

type Expiring = DomainEventData<typeof AbonementExpiring>;

/**
 * The notice to the client of an abonement whose term ends soon: SMS and email from the
 * location it was sold at, each only if its switch is on. One notice per abonement: the mark of
 * the event, the messages and a message already logged for the abonement keep it single.
 */
@Injectable()
@DomainEventSubscriber(ABONEMENT_NOTICES_QUEUE)
export class AbonementNoticesService {
  private readonly logger = new Logger(AbonementNoticesService.name);
  private readonly host: string;
  private readonly origin: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly abonements: AbonementPublicReadsService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly notifications: NotificationsService,
    private readonly locations: LocationService,
    private readonly bookingPages: BookingPagesService,
    private readonly inbox: DomainEventInbox,
    config: ConfigService,
  ) {
    const domain = config.get<IFrontendConfig>('frontend')!.domain;
    this.host = shortLinkHost(domain);
    this.origin = shortLinkOrigin(domain);
  }

  /** `AbonementExpiring`: the client learns that the term ends with visits left. */
  @OnDomainEvent(AbonementExpiring)
  async onExpiring(
    message: DomainEventMessage<Expiring>,
  ): Promise<void> {
    const sent = await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, ABONEMENT_NOTICES_QUEUE)))
        return null;
      return this.notify(message.data, tx);
    });
    if (!sent) {
      this.logger.log(
        `abonement expiring notice already handled: accountId=${message.data.accountId} eventId=${message.id}`,
      );
      return;
    }
    this.logger.log(
      `abonement expiring notice: accountId=${message.data.accountId} sms=${sent.sms} email=${sent.email}`,
    );
  }

  /** The notice by every channel that is on; which channels went. */
  async notify(
    event: Expiring,
    tx: Prisma.TransactionClient,
  ): Promise<{ sms: boolean; email: boolean }> {
    const none = { sms: false, email: false };
    const row = await this.abonements.forNotice(event.accountId, tx);
    if (!row?.client || row.status !== LoyaltyAccountStatus.ACTIVE) return none;
    const [smsSent, emailSent] = await Promise.all([
      this.clientNotifications.hasAbonementSms(row.id, tx),
      this.notifications.hasAbonementEmail(row.id, tx),
    ]);
    if (smsSent || emailSent) return none;
    const { client } = row;
    const locationId = row.soldLocationId;
    const slug = (
      await this.bookingPages.publishedSlugsByLocation([locationId])
    ).get(locationId);
    const sms: SmsMessage | null = client.phone
      ? await this.clientNotifications.queueAbonementSms(
          {
            accountId: row.id,
            locationId,
            phone: client.phone,
            clientName: `${client.firstName} ${client.lastName}`.trim(),
            values: {
              name: row.name,
              visits: abonementVisitsLabel(event.visits),
              validUntil: certificateDayLabel(event.validUntil),
              link: bookingPageLink(this.host, BOOKING_PAGE_PATH, slug) ?? '',
            },
          },
          tx,
        )
      : null;
    let email = false;
    if (
      client.email &&
      (await this.clientNotifications.abonementEmailEnabled(locationId))
    ) {
      await this.notifications.enqueue(
        new AbonementNotification(client.email, {
          locationId,
          accountId: row.id,
          recipientFirstName: client.firstName,
          abonementName: row.name,
          remaining: abonementVisitsLabel(event.visits),
          validUntil: certificateEmailDayLabel(event.validUntil),
          validAtLocations: await this.locationNames(row),
          link: bookingPageLink(this.origin, BOOKING_PAGE_PATH, slug),
        }),
        tx,
      );
      email = true;
    }
    return { sms: sms !== null, email };
  }

  private async locationNames(row: AbonementNoticeRow): Promise<string[]> {
    const names = await this.locations.findNames(abonementLocationIds(row));
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }
}

