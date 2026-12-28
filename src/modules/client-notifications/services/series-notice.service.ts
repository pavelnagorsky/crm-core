import { Injectable } from '@nestjs/common';
import { Prisma, SmsMessageKind } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';
import { GroupSeriesNotification } from '../../notifications/messages/group-series.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { smsEventSetting } from '../constants/sms-event-settings.constants.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';
import { SeriesNotice } from '../interfaces/series-notice.interface.js';
import { SmsSeriesKind } from '../interfaces/sms-series-kind.interface.js';
import { seriesDaysLong } from '../rules/series-schedule.rules.js';
import { composeSeriesSms } from '../rules/series-sms-compose.rules.js';
import { SERIES_MESSAGE_KINDS } from '../telegram/constants/series-message-kinds.constants.js';
import { SeriesMessagePayload } from '../telegram/interfaces/series-message-payload.interface.js';
import { eventSendAt, isNight } from '../rules/sms-night.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { NoticeChats } from './notice-chats.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsOutboxService } from './sms-outbox.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

/** The emails follow the switches of the same changes of a booking. */
const EMAIL_TOGGLES = {
  [SmsMessageKind.SERIES_ENROLLED]: 'emailStaffCreated',
  [SmsMessageKind.SERIES_CHANGED]: 'emailStaffRescheduled',
  [SmsMessageKind.SERIES_ENDED]: 'emailStaffCancelled',
  [SmsMessageKind.SERIES_LEFT]: 'emailStaffCancelled',
} as const satisfies Record<SmsSeriesKind, keyof ClientNotificationsRow>;

/** The message (the bot of the salon, else SMS) and the email about a series to one client, queued in the transaction of the event. */
@Injectable()
export class SeriesNoticeService {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsReadyConnectionService,
    private readonly locations: SmsLocationService,
    private readonly outbox: SmsOutboxService,
    private readonly notifications: NotificationsService,
    private readonly chats: NoticeChats,
    private readonly bot: ClientBotMessages,
  ) {}

  /** `cause` names the event once for a client. The job of the message delivers it. */
  async queue(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
    cause: string,
  ): Promise<void> {
    const settings = await this.settings.get(notice.locationId, tx);
    if (client.email && settings[EMAIL_TOGGLES[notice.kind]]) {
      const { email } = await this.locations.bookingPage(notice.locationId, tx);
      await this.queueEmail(tx, notice, client, client.email, email);
    }
    const { telegram } = smsEventSetting(notice.kind);
    const chat =
      telegram && settings[telegram]
        ? await this.chats.ofClient(notice.locationId, client, tx)
        : null;
    if (chat) await this.queueToBot(tx, notice, client, chat.id, cause);
    else await this.queueSms(tx, notice, client);
  }

  private async queueToBot(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
    chatId: string,
    cause: string,
  ): Promise<void> {
    const now = new Date();
    const { timezone } = await this.locations.profile(notice.locationId, tx);
    const kind = SERIES_MESSAGE_KINDS[notice.kind];
    await this.bot.queue(
      {
        chatId,
        kind,
        payload: {
          seriesId: notice.seriesId,
          clientId: client.id,
          fromStartAt: notice.fromStartAt.toISOString(),
          reason: notice.reason,
        } satisfies SeriesMessagePayload,
        dedupeKey: `${cause}:${kind}:${client.id}`,
        silent: isNight(now, timezone),
      },
      tx,
      now,
    );
  }

  /** The SMS alone, when it is on. A night one waits for 9:00. */
  async queueSms(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
  ): Promise<void> {
    const settings = await this.settings.get(notice.locationId, tx);
    if (!settings[smsEventSetting(notice.kind).toggle]) return;
    const { sms: link } = await this.locations.bookingPage(
      notice.locationId,
      tx,
    );
    const phone = client.phone?.trim();
    const connection = await this.connections.find(notice.locationId, tx);
    if (!phone || !connection) return;
    const { salon, timezone } = await this.locations.profile(
      notice.locationId,
      tx,
    );
    const setting = smsEventSetting(notice.kind);
    await this.outbox.enqueue(
      composeSeriesSms({
        notice,
        client,
        phone,
        template: settings[setting.text] ?? SMS_DEFAULT_TEXTS[notice.kind],
        salon,
        timezone,
        link,
        provider: connection.provider,
        sender: connection.sender,
        sendAt: eventSendAt(new Date(), timezone),
      }),
      tx,
    );
  }

  private async queueEmail(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
    to: string,
    link: string | null,
  ): Promise<void> {
    const { terms, timezone } = await this.locations.profile(
      notice.locationId,
      tx,
    );
    await this.notifications.enqueue(
      new GroupSeriesNotification(to, {
        variant: notice.kind,
        locationId: notice.locationId,
        clientFirstName: client.firstName,
        serviceTitle: notice.serviceTitle,
        schedule: `${seriesDaysLong(notice.weekdays)} в ${notice.time}`,
        fromStartAt: notice.fromStartAt,
        endsOn:
          notice.endsOn === null
            ? null
            : TimeUtils.zonedDateStart(notice.endsOn, timezone),
        staffLabel: capitalizeTerm(terms.person.nom),
        staffName: notice.staffName,
        reason: notice.reason,
        link,
        timezone,
      }),
      tx,
    );
  }
}
