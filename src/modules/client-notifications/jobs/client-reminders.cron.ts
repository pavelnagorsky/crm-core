import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { LocationSmsReminder, SmsConnectionStatus, SmsMessageKind } from '@prisma/client';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { composeBookingSms } from '../rules/sms-compose.rules.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { dueReminders, reminderLeadMs } from '../rules/sms-reminder.rules.js';
import { BookingShortLinkService } from '../services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { SmsMessageService } from '../services/sms-message.service.js';
import { SmsOutboxService } from '../services/sms-outbox.service.js';

/** SMS reminders: every minute, the reminders whose moment (night already shifted) has come. */
@Injectable()
export class ClientRemindersCron {
  private readonly logger = new Logger(ClientRemindersCron.name);

  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsConnectionFacade,
    private readonly bookings: SmsBookingReader,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async run(now = new Date()): Promise<number> {
    const byLocation = new Map<string, LocationSmsReminder[]>();
    for (const reminder of await this.settings.enabledReminders())
      byLocation.set(reminder.locationId, [
        ...(byLocation.get(reminder.locationId) ?? []),
        reminder,
      ]);
    let queued = 0;
    for (const [locationId, rules] of byLocation) {
      queued += await this.remindLocation(locationId, rules, now).catch(
        (error: unknown) => {
          this.logger.error(
            `Reminders failed: locationId=${locationId}`,
            error instanceof Error ? error.stack : String(error),
          );
          return 0;
        },
      );
    }
    if (queued) this.logger.log(`sms reminders queued: count=${queued}`);
    return queued;
  }

  private async remindLocation(
    locationId: string,
    rules: LocationSmsReminder[],
    now: Date,
  ): Promise<number> {
    const bookings = await this.bookings.remindable(
      locationId,
      now,
      new Date(now.getTime() + reminderLeadMs(rules)),
    );
    if (!bookings.length) return 0;
    const profile = await this.locations.profile(locationId);
    const due = bookings.flatMap((booking) =>
      dueReminders(booking, rules, profile.timezone, now).map((reminder) => ({
        booking,
        ...reminder,
      })),
    );
    if (!due.length) return 0;
    const used = await this.messages.reminderKeys(due.map((r) => r.booking.id));
    const fresh = due.filter(
      (r) => !used.has(`${r.booking.id}|${r.reminderKey}`),
    );
    if (!fresh.length) return 0;

    const connection = await this.connections.active(locationId);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      return 0;
    const template =
      (await this.settings.get(locationId)).textReminder ??
      SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER];

    const withLink = usesLink(template);
    let queued = 0;
    for (const reminder of fresh) {
      try {
        await this.messages.transaction(async (tx) =>
          this.outbox.enqueue(
            composeBookingSms({
              booking: reminder.booking,
              kind: SmsMessageKind.REMINDER,
              template,
              link: withLink
                ? await this.shortLinks.url(reminder.booking.id, tx)
                : '',
              profile,
              provider: connection.provider,
              sender: connection.sender,
              sendAt: reminder.sendAt,
              reminderKey: reminder.reminderKey,
            }),
            tx,
          ),
        );
        queued++;
      } catch (error) {
        // Another run took this reminder.
        if (
          (error as { code?: string })?.code ===
          PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
        )
          continue;
        throw error;
      }
    }
    return queued;
  }
}
