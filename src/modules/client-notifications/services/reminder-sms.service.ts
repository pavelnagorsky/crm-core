import { Injectable } from '@nestjs/common';
import { Prisma, SmsMessageKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import { composeBookingSms } from '../rules/sms-compose.rules.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsOutboxService } from './sms-outbox.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

/** The SMS reminders of a booking. */
@Injectable()
export class ReminderSmsService {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsReadyConnectionService,
    private readonly locations: SmsLocationService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  /** False when nothing went because the connection is not ready. */
  async queue(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    due: readonly SmsReminderDue[],
  ): Promise<boolean> {
    const connection = await this.connections.find(booking.locationId, tx);
    if (!connection) return false;
    const [profile, settings] = await Promise.all([
      this.locations.profile(booking.locationId, tx),
      this.settings.get(booking.locationId, tx),
    ]);
    const template =
      settings.textReminder ?? SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER];
    const link = usesLink(template)
      ? await this.shortLinks.url(booking.id, tx)
      : '';
    for (const reminder of due)
      await this.outbox.enqueue(
        composeBookingSms({
          booking,
          kind: SmsMessageKind.REMINDER,
          template,
          link,
          profile,
          provider: connection.provider,
          sender: connection.sender,
          sendAt: reminder.sendAt,
          reminderKey: reminder.reminderKey,
        }),
        tx,
      );
    return true;
  }
}
