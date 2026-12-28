import { Injectable } from '@nestjs/common';
import { LocationSmsReminder, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { ClientNotificationsFormRow } from '../interfaces/client-notifications-form-row.interface.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { DEFAULT_REMINDERS } from '../constants/default-reminders.constants.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { SmsReminderRule } from '../interfaces/sms-reminder-rule.interface.js';

/**
 * Owns LocationClientNotifications and LocationSmsReminder. A location without a row (created
 * after the migration and never saved) reads the defaults; the row appears on the first save.
 */
@Injectable()
export class ClientNotificationSettingsService {
  constructor(private readonly db: DatabaseService) {}

  async get(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<ClientNotificationsRow> {
    const row = await db.locationClientNotifications.findUnique({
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
    row: ClientNotificationsFormRow,
    reminders: (SmsReminderRule & { enabled: boolean; telegram: boolean })[],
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
            telegram: reminder.telegram,
            kind: reminder.kind,
            days: reminder.days,
            time: reminder.time,
            hours: reminder.hours,
          })),
        });
    });
  }

  /** Once in the life of a location: one that has any keeps them. */
  async createDefaultReminders(locationId: string): Promise<void> {
    if (await this.db.locationSmsReminder.count({ where: { locationId } }))
      return;
    await this.db.locationSmsReminder.createMany({
      data: DEFAULT_REMINDERS.map((reminder) => ({ ...reminder, locationId })),
      skipDuplicates: true,
    });
  }

  /** The reminders of an active location that go by SMS or by the bot, in screen order. */
  async enabledRules(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<LocationSmsReminder[]> {
    return db.locationSmsReminder.findMany({
      where: {
        locationId,
        OR: [{ enabled: true }, { telegram: true }],
        location: ACTIVE_LOCATION_WHERE,
      },
      orderBy: { position: 'asc' },
    });
  }
}
