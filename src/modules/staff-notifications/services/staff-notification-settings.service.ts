import { HttpStatus, Injectable } from '@nestjs/common';
import {
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { StaffNotificationSettingsView } from '../interfaces/staff-notification-settings-view.interface.js';
import { StaffNotificationTopicSetting } from '../interfaces/staff-notification-topic-setting.interface.js';
import { availableTopics } from '../rules/staff-notification-registry.rules.js';
import { staffNotificationPreferences } from '../rules/staff-notification-settings.rules.js';

/** Owns StaffNotificationSettings: the «Мои» tab of a person in a location. */
@Injectable()
export class StaffNotificationSettingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AccessService,
    private readonly users: UserService,
  ) {}

  /** Saved settings of the people in the location; people without a row are absent. */
  async findMany(
    userIds: string[],
    locationId: string,
  ): Promise<Map<string, StaffNotificationSettings>> {
    if (!userIds.length) return new Map();
    const rows = await this.db.staffNotificationSettings.findMany({
      where: { locationId, userId: { in: userIds } },
    });
    return new Map(rows.map((row) => [row.userId, row]));
  }

  find(
    userId: string,
    locationId: string,
  ): Promise<StaffNotificationSettings | null> {
    return this.db.staffNotificationSettings.findUnique({
      where: { userId_locationId: { userId, locationId } },
    });
  }

  /** Topics the person can get with their access now; the definitions decide which. */
  async view(
    userId: string,
    locationId: string,
  ): Promise<StaffNotificationSettingsView> {
    const [saved, access, emailAvailable] = await Promise.all([
      this.find(userId, locationId),
      this.access.bookingReadAccess(userId, locationId),
      this.emailAvailable(userId),
    ]);
    const preferences = staffNotificationPreferences(saved, {
      all: access?.all ?? false,
    });
    return {
      scope: preferences.scope,
      canChooseScope: access?.all ?? false,
      emailAvailable,
      topics: (access ? availableTopics(access) : []).map(
        ({ topic, email }) => ({
          topic,
          inApp: preferences.inApp.includes(topic),
          email: email ? preferences.email.includes(topic) : null,
        }),
      ),
    };
  }

  /**
   * Saves the given topics the person can get; others keep their saved values (or the defaults),
   * and `email` of a topic without email is ignored.
   */
  async save(
    userId: string,
    locationId: string,
    scope: StaffNotificationScope,
    topics: StaffNotificationTopicSetting[],
  ): Promise<StaffNotificationSettingsView> {
    const [saved, access] = await Promise.all([
      this.find(userId, locationId),
      this.access.bookingReadAccess(userId, locationId),
    ]);
    // Only someone who sees every booking of the location picks «Все записи филиала».
    if (scope === StaffNotificationScope.ALL && !access?.all)
      throw new AppException(
        ErrorCode.STAFF_NOTIFICATION_SCOPE_FORBIDDEN,
        HttpStatus.BAD_REQUEST,
      );
    const data = { scope, ...mergeTopics(saved, access, topics) };
    await this.db.staffNotificationSettings.upsert({
      where: { userId_locationId: { userId, locationId } },
      create: { userId, locationId, ...data },
      update: data,
    });
    return this.view(userId, locationId);
  }

  private async emailAvailable(userId: string): Promise<boolean> {
    const [user] = await this.users.findAccessParticipants([userId]);
    return !!user?.email;
  }
}

function mergeTopics(
  saved: StaffNotificationSettings | null,
  access: BookingReadAccess | null,
  topics: StaffNotificationTopicSetting[],
): { inApp: StaffNotificationTopic[]; email: StaffNotificationTopic[] } {
  const current = staffNotificationPreferences(saved, {
    all: access?.all ?? false,
  });
  const inApp = new Set(current.inApp);
  const email = new Set(current.email);
  const available = new Map(
    (access ? availableTopics(access) : []).map((item) => [
      item.topic,
      item.email,
    ]),
  );
  for (const row of topics) {
    const hasEmail = available.get(row.topic);
    if (hasEmail === undefined) continue;
    toggle(inApp, row.topic, row.inApp);
    if (hasEmail && row.email !== null) toggle(email, row.topic, row.email);
  }
  return { inApp: [...inApp], email: [...email] };
}

function toggle<T>(set: Set<T>, value: T, on: boolean): void {
  if (on) set.add(value);
  else set.delete(value);
}
