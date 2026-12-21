import { Injectable } from '@nestjs/common';
import { Prisma, SmsMessageKind } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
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
import { eventSendAt } from '../rules/sms-night.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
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

/** The SMS and the email about a series to one client, queued in the transaction of the event. */
@Injectable()
export class SeriesNoticeService {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsReadyConnectionService,
    private readonly locations: SmsLocationService,
    private readonly outbox: SmsOutboxService,
    private readonly notifications: NotificationsService,
  ) {}

  async queue(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
  ): Promise<void> {
    const settings = await this.settings.get(notice.locationId, tx);
    const link = await this.locations.bookingPage(notice.locationId, tx);
    if (settings[smsEventSetting(notice.kind).toggle])
      await this.queueSms(tx, notice, client, settings, link.sms);
    if (client.email && settings[EMAIL_TOGGLES[notice.kind]])
      await this.queueEmail(tx, notice, client, client.email, link.email);
  }

  /** A night SMS waits for 9:00. */
  private async queueSms(
    tx: Prisma.TransactionClient,
    notice: SeriesNotice,
    client: SeriesNoticeClient,
    settings: ClientNotificationsRow,
    link: string,
  ): Promise<void> {
    const phone = client.phone?.trim();
    const connection = await this.connections.find(notice.locationId, tx);
    if (!phone || !connection) return;
    const { salon, timezone } = await this.locations.profile(notice.locationId, tx);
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
    const { terms, timezone } = await this.locations.profile(notice.locationId, tx);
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
