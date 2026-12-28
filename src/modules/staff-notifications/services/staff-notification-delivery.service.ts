import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffNotification, StaffNotificationKind } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { AccessService } from '../../access/services/access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { TelegramCardDraft } from '../../telegram/interfaces/telegram-card-draft.interface.js';
import { TelegramRecipient } from '../../telegram/interfaces/telegram-recipient.interface.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { UserService } from '../../user/services/user.service.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationDefinition } from '../interfaces/staff-notification-definition.type.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import { StaffNotificationEmailMessage } from '../interfaces/staff-notification-email-message.type.js';
import { StaffNotificationKindSpec } from '../interfaces/staff-notification-kind-spec.interface.js';
import { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';
import {
  baselineState,
  bookingState,
  coalescedOutcome,
} from '../rules/staff-notice-coalesce.rules.js';
import { noticeCardDraft } from '../rules/staff-notice-card.rules.js';
import { bookingData } from '../rules/staff-notification-data.rules.js';
import {
  deliverySpec,
  mayReceive,
} from '../rules/staff-notification-registry.rules.js';
import {
  staffNotificationPreferences,
  wantsEmail,
  wantsInApp,
  wantsTelegram,
  wantsTopic,
} from '../rules/staff-notification-settings.rules.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationPlaceService } from './staff-notification-place.service.js';
import { StaffNotificationSettingsService } from './staff-notification-settings.service.js';
import { StaffNotificationService } from './staff-notification.service.js';

interface Content {
  definition: StaffNotificationDefinition;
  spec: StaffNotificationKindSpec;
  data: StaffNotificationData;
}

/**
 * Delivers a due notification: checks access again, works out what folded colleague changes add
 * up to, puts the row into the feed and queues the email and the Telegram card the person wants. What a kind needs comes
 * from its definition.
 */
@Injectable()
export class StaffNotificationDeliveryService {
  private readonly logger = new Logger(StaffNotificationDeliveryService.name);
  private readonly frontendDomain: string;

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly settings: StaffNotificationSettingsService,
    private readonly reader: StaffNoticeReader,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly locations: LocationService,
    private readonly notifications: NotificationsService,
    private readonly cards: TelegramCardsService,
    private readonly places: StaffNotificationPlaceService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** Does nothing for a delivered row or one postponed past `now`: its own job comes later. */
  async process(id: string, now = new Date()): Promise<void> {
    const row = await this.rows.find(id);
    if (!row || row.deliveredAt || row.deliverAt > now) return;
    // A brand row: access in any location of the brand.
    const access = row.locationId
      ? await this.access.staffNotificationAccess(row.userId, row.locationId)
      : await this.access.staffNotificationBrandAccess(row.userId, row.brandId);
    if (!access) return this.drop(row, 'no access');
    const content = await this.content(row);
    if (!content) return this.drop(row, 'nothing changed');
    const { definition, spec, data } = content;
    const saved = await this.settings.findForTopic(
      [row.userId],
      row.locationId,
      row.brandId,
      spec.topic,
    );
    const preferences = staffNotificationPreferences(
      saved.get(row.userId) ?? null,
      access,
    );
    if (!mayReceive(definition.reach, access))
      return this.drop(row, 'no access');
    const link = (await this.cards.liveLinks([row.userId])).get(row.userId);
    const isWanted = wantsTopic(preferences, spec.topic, !!link);
    const isLast = definition.reach.ownersWhenNobody && access.owner;
    if (!isWanted && !isLast) return this.drop(row, 'switched off');
    const email =
      // Brand rows have no email (checked at start).
      spec.email && row.locationId && wantsEmail(preferences, spec.topic)
        ? await this.email(
            row,
            row.locationId,
            spec.email,
            spec.kind,
            data,
            access,
          )
        : null;
    // An owner nobody else answers for: the bell and Telegram, whatever is switched off.
    const inApp = !isWanted || wantsInApp(preferences, spec.topic);
    const card =
      link && (!isWanted || wantsTelegram(preferences, spec.topic))
        ? await this.card(row, data, link, inApp, now)
        : null;
    const delivered = await this.rows.transaction(async (tx) => {
      // Bell off: nothing for the feed, only the other channels.
      const taken = inApp
        ? await this.rows.markDelivered(row, spec.kind, data, !!email, now, tx)
        : await this.rows.consume(row, tx);
      if (!taken) return false;
      if (email) await this.notifications.enqueue(email, tx);
      if (card) await this.cards.create([card], tx);
      return true;
    });
    if (delivered)
      this.logger.log(
        `staff notification delivered: id=${row.id} userId=${row.userId} kind=${spec.kind} email=${!!email} bell=${inApp} telegram=${!!card}`,
      );
  }

  /** The definition, kind and text data; null when colleague changes added up to nothing. */
  private async content(row: StaffNotification): Promise<Content | null> {
    if (!row.coalesce) {
      const found = row.kind ? deliverySpec(false, row.kind) : null;
      return found
        ? { ...found, data: row.payload as unknown as StaffNotificationData }
        : null;
    }
    const booking = row.bookingId
      ? await this.reader.booking(row.bookingId)
      : null;
    const outcome = coalescedOutcome(
      baselineState(row.baseline as unknown as StaffNoticeBaseline | null),
      bookingState(booking),
      row.userId,
    );
    if (!outcome || !booking) return null;
    const found = deliverySpec(true, outcome.kind);
    if (!found) return null;
    return {
      ...found,
      data: bookingData(outcome.kind, booking, outcome.previousStartAt),
    };
  }

  /** Null when the location is gone: there is nothing to open any more. */
  private async card(
    row: StaffNotification,
    data: StaffNotificationData,
    { linkId }: TelegramRecipient,
    inBell: boolean,
    now: Date,
  ): Promise<TelegramCardDraft | null> {
    const place = await this.places.find(row);
    return (
      place &&
      noticeCardDraft({
        row,
        data,
        linkId,
        timezone: place.timezone,
        inBell,
        now,
      })
    );
  }

  /** Null when the person has no email or the notification has nothing to send. */
  private async email(
    row: StaffNotification,
    locationId: string,
    build: StaffNotificationEmail,
    kind: StaffNotificationKind,
    data: StaffNotificationData,
    access: StaffNotificationAccess,
  ): Promise<StaffNotificationEmailMessage | null> {
    const [user] = await this.users.findAccessParticipants([row.userId]);
    if (!user?.email) return null;
    const [location, terms] = await Promise.all([
      this.locations.findById(locationId),
      this.locations.getTerms(locationId),
    ]);
    return build({
      kind,
      byClient: row.byClient,
      data,
      link: row.link as unknown as StaffNotificationLink,
      locationId,
      brandId: row.brandId,
      recipientEmail: user.email,
      recipientFirstName: user.firstName,
      locationName: access.locationCount > 1 ? location.name : null,
      timezone: location.timezone,
      resourceLabel: capitalizeTerm(terms.resource.nom),
      frontendDomain: this.frontendDomain,
    });
  }

  private async drop(row: StaffNotification, reason: string): Promise<void> {
    await this.rows.discard(row);
    this.logger.log(
      `staff notification dropped: id=${row.id} userId=${row.userId} reason=${reason}`,
    );
  }
}
