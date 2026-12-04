import { HttpStatus, Injectable } from '@nestjs/common';
import {
  StaffNotificationScope,
  StaffNotificationSettings,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationSettingsView } from '../interfaces/staff-notification-settings-view.interface.js';
import { StaffNotificationTopicSetting } from '../interfaces/staff-notification-topic-setting.interface.js';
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

  async view(
    userId: string,
    locationId: string,
  ): Promise<StaffNotificationSettingsView> {
    const [saved, access, emailAvailable] = await Promise.all([
      this.find(userId, locationId),
      this.access.bookingReadAccess(userId, locationId),
      this.emailAvailable(userId),
    ]);
    const canChooseScope = access?.all ?? false;
    const preferences = staffNotificationPreferences(saved, {
      all: canChooseScope,
    });
    return {
      scope: preferences.scope,
      canChooseScope,
      canManageSms: access?.manageSettings ?? false,
      canSeeInventory: access?.inventory ?? false,
      emailAvailable,
      topics: STAFF_NOTIFICATION_TOPICS.map((topic) => ({
        topic,
        inApp: preferences.inApp.includes(topic),
        email: preferences.email.includes(topic),
      })),
    };
  }

  async save(
    userId: string,
    locationId: string,
    scope: StaffNotificationScope,
    topics: StaffNotificationTopicSetting[],
  ): Promise<StaffNotificationSettingsView> {
    if (
      scope === StaffNotificationScope.ALL &&
      !(await this.canChooseScope(userId, locationId))
    )
      throw new AppException(
        ErrorCode.STAFF_NOTIFICATION_SCOPE_FORBIDDEN,
        HttpStatus.BAD_REQUEST,
      );
    const data = {
      scope,
      inApp: topics.filter((row) => row.inApp).map((row) => row.topic),
      email: topics.filter((row) => row.email).map((row) => row.topic),
    };
    await this.db.staffNotificationSettings.upsert({
      where: { userId_locationId: { userId, locationId } },
      create: { userId, locationId, ...data },
      update: data,
    });
    return this.view(userId, locationId);
  }

  /** Only someone who sees every booking of the location picks «Все записи филиала». */
  private async canChooseScope(
    userId: string,
    locationId: string,
  ): Promise<boolean> {
    return (
      (await this.access.bookingReadAccess(userId, locationId))?.all ?? false
    );
  }

  private async emailAvailable(userId: string): Promise<boolean> {
    const [user] = await this.users.findAccessParticipants([userId]);
    return !!user?.email;
  }
}
