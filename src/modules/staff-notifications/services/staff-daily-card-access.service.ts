import { Injectable } from '@nestjs/common';
import { AccessService } from '../../access/services/access.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffNotificationPreferences } from '../interfaces/staff-notification-preferences.interface.js';
import { staffNotificationPreferences } from '../rules/staff-notification-settings.rules.js';
import {
  seesLocationAnalytics,
  staffPrincipal,
} from '../rules/staff-principal.rules.js';
import { StaffNotificationSettingsService } from './staff-notification-settings.service.js';

type SummaryMessage = keyof Pick<
  StaffNotificationPreferences,
  'tomorrowSchedule' | 'daySummary' | 'weekSummary'
>;

/** Who has a daily message or the weekly email on and may read it now. */
@Injectable()
export class StaffDailyCardAccess {
  constructor(
    private readonly access: AccessService,
    private readonly settings: StaffNotificationSettingsService,
  ) {}

  /** The person as the permission checks know them; null: the account is gone. */
  async principal(userId: string): Promise<TokenPayloadDto | null> {
    const user = await this.access.userAccess(userId);
    return user && staffPrincipal(userId, user);
  }

  /** Of these people the ones who get the message about the location. */
  async wanting(
    userIds: string[],
    locationId: string,
    message: SummaryMessage,
  ): Promise<string[]> {
    if (!userIds.length) return [];
    const saved = await this.settings.findMany(userIds, locationId);
    const allowed = await Promise.all(
      userIds.map(
        async (userId) =>
          staffNotificationPreferences(saved.get(userId) ?? null, null)[
            message
          ] && (await this.may(userId, locationId, message)),
      ),
    );
    return userIds.filter((_, index) => allowed[index]);
  }

  private async may(
    userId: string,
    locationId: string,
    message: SummaryMessage,
  ): Promise<boolean> {
    if (message === 'tomorrowSchedule')
      return !!(await this.access.staffNotificationAccess(userId, locationId))
        ?.bookings;
    const principal = await this.principal(userId);
    return !!principal && seesLocationAnalytics(principal, locationId);
  }
}
