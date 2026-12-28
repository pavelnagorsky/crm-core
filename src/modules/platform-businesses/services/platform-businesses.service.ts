import { Injectable, NotFoundException } from '@nestjs/common';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { AccessDirectoryService } from '../../access/directory/services/access-directory.service.js';
import { LocationSetupFacade } from '../../location-setup/location-setup.facade.js';
import { LocationDirectoryService } from '../../location/directory/services/location-directory.service.js';
import { ActivityWeek } from '../../platform-activity/interfaces/activity-week.interface.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { PlatformBusinessOrderBy } from '../enums/platform-business-order-by.enum.js';
import { PlatformBusinessCard } from '../interfaces/platform-business-card.interface.js';
import { PlatformBusinessCounts } from '../interfaces/platform-business-counts.interface.js';
import { PlatformBusinessFilter } from '../interfaces/platform-business-filter.interface.js';
import { PlatformBusinessMember } from '../interfaces/platform-business-member.interface.js';
import { PlatformBusinessRow } from '../interfaces/platform-business-row.interface.js';
import {
  countBusinesses,
  matchesFilter,
  sortBusinesses,
} from '../rules/business-list.js';
import { PlatformBusinessRowsService } from './platform-business-rows.service.js';

/** Businesses of the platform for its administrator: the list and the card. */
const ACTIVITY_WEEKS = 26;

@Injectable()
export class PlatformBusinessesService {
  constructor(
    private readonly rows: PlatformBusinessRowsService,
    private readonly activityFacts: PlatformActivityFacade,
    private readonly setup: LocationSetupFacade,
    private readonly access: AccessDirectoryService,
    private readonly users: UserDirectoryService,
    private readonly locations: LocationDirectoryService,
  ) {}

  async search(
    filter: PlatformBusinessFilter,
    page: number,
    pageSize: number,
    orderBy?: PlatformBusinessOrderBy,
    orderDirection?: OrderDirection,
  ): Promise<{ items: PlatformBusinessRow[]; totalItems: number }> {
    const found = (await this.rows.load()).filter(
      (row) =>
        (!filter.stage || row.stage === filter.stage) &&
        matchesFilter(row, filter),
    );
    return {
      items: sortBusinesses(found, orderBy, orderDirection).slice(
        (page - 1) * pageSize,
        page * pageSize,
      ),
      totalItems: found.length,
    };
  }

  async counts(
    filter: PlatformBusinessFilter,
  ): Promise<PlatformBusinessCounts> {
    return countBusinesses(await this.rows.load(), filter);
  }

  async card(brandId: string): Promise<PlatformBusinessCard> {
    const [row] = await this.rows.load([brandId]);
    if (!row) throw new NotFoundException('Business not found');
    const [features, previousBookings30, steps] = await Promise.all([
      this.activityFacts.recentFeatureUse(brandId),
      this.activityFacts.previousBookings(brandId),
      this.setup.steps(row.locations.map((location) => location.id)),
    ]);
    return { row, features, previousBookings30, steps };
  }

  activity(brandId: string): Promise<ActivityWeek[]> {
    return this.activityFacts.weeklyByBrand(brandId, ACTIVITY_WEEKS);
  }

  /** People with access, the ones with a role in the whole business first. */
  async members(brandId: string): Promise<PlatformBusinessMember[]> {
    const [roles, locations] = await Promise.all([
      this.access.membersOf(brandId),
      this.locations.byBrands([brandId]),
    ]);
    const names = new Map(locations.map(({ id, name }) => [id, name]));
    const users = await this.users.contacts(roles.map(({ userId }) => userId));
    const members = users.map((user) => ({
      user,
      roles: roles
        .filter(({ userId }) => userId === user.id)
        .map((role) => ({
          ...role,
          locationName: role.locationId
            ? (names.get(role.locationId) ?? null)
            : null,
        })),
    }));
    const rank = ({ roles: own }: PlatformBusinessMember) =>
      own.some(({ role, locationId }) => !locationId && role === 'OWNER')
        ? 0
        : own.some(({ locationId }) => !locationId)
          ? 1
          : 2;
    return members.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        a.user.createdAt.getTime() - b.user.createdAt.getTime(),
    );
  }
}
