import { Injectable } from '@nestjs/common';
import {
  LocationSmsReminder,
  SmsConnectionStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { SmsReminderRule } from '../interfaces/sms-reminder-rule.interface.js';

/**
 * Owns LocationClientNotifications and LocationSmsReminder. A location without a row (created
 * after the migration and never saved) reads the defaults; the row appears on the first save.
 */
@Injectable()
export class ClientNotificationSettingsService {
  constructor(private readonly db: DatabaseService) {}

  async get(locationId: string): Promise<ClientNotificationsRow> {
    const row = await this.db.locationClientNotifications.findUnique({
      where: { locationId },
    });
    return row ?? defaultClientNotifications(locationId);
  }

  reminders(locationId: string): Promise<LocationSmsReminder[]> {
    return this.db.locationSmsReminder.findMany({
      where: { locationId },
      orderBy: { position: 'asc' },
    });
  }

  /** Replaces the settings and the reminders (positions follow the order). */
  async save(
    locationId: string,
    row: Omit<ClientNotificationsRow, 'locationId'>,
    reminders: (SmsReminderRule & { enabled: boolean })[],
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.locationClientNotifications.upsert({
        where: { locationId },
        create: { locationId, ...row },
        update: row,
      });
      await tx.locationSmsReminder.deleteMany({ where: { locationId } });
      if (reminders.length)
        await tx.locationSmsReminder.createMany({
          data: reminders.map((reminder, index) => ({
            locationId,
            position: index + 1,
            enabled: reminder.enabled,
            kind: reminder.kind,
            days: reminder.days,
            time: reminder.time,
            hours: reminder.hours,
          })),
        });
    });
  }

  /**
   * Enabled reminders of locations that can send now: an ACTIVE connection with a sender.
   * One query for the reminders cron; the connection is only filtered on, read through the facade later.
   */
  enabledReminders(): Promise<
    (LocationSmsReminder & { location: { timezone: string } })[]
  > {
    return this.db.locationSmsReminder.findMany({
      where: {
        enabled: true,
        location: {
          ...ACTIVE_LOCATION_WHERE,
          smsConnection: {
            status: SmsConnectionStatus.ACTIVE,
            sender: { not: null },
          },
        },
      },
      include: { location: { select: { timezone: true } } },
      orderBy: [{ locationId: 'asc' }, { position: 'asc' }],
    });
  }
}
