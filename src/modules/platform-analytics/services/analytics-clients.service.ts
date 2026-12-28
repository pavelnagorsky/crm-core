import { Injectable } from '@nestjs/common';
import { BusinessType } from '@prisma/client';
import { ServicePopularityService } from '../../bookings/aggregates/services/service-popularity.service.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import {
  NO_DATA,
  SERVICE_MIN_BUSINESSES,
} from '../constants/analytics.constants.js';
import { AnalyticsLocationsCount } from '../enums/analytics-locations-count.enum.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsTeamSize } from '../enums/analytics-team-size.enum.js';
import { AnalyticsLists } from '../interfaces/analytics-lists.type.js';
import { AnalyticsScope } from '../interfaces/analytics-scope.interface.js';
import { ClientsSnapshot } from '../interfaces/clients-snapshot.interface.js';
import { ServicesSnapshot } from '../interfaces/services-snapshot.interface.js';
import {
  byActivity,
  idsBy,
  idsOf,
  isPayingNow,
  isWorking,
  listKey,
} from '../rules/business-lists.js';
import {
  cityGroups,
  locationsCountOf,
  teamSizeOf,
} from '../rules/client-groups.js';
import { slices } from '../rules/slices.js';
import { AnalyticsScopeService } from './analytics-scope.service.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

/** «Клиенты»: the living businesses, each counted once by its earliest location. */
@Injectable()
export class AnalyticsClientsService {
  constructor(
    private readonly snapshots: AnalyticsSnapshotsService,
    private readonly scope: AnalyticsScopeService,
    private readonly activity: PlatformActivityFacade,
    private readonly popularity: ServicePopularityService,
  ) {}

  snapshot(
    period: AnalyticsPeriod,
    now = new Date(),
  ): Promise<ClientsSnapshot> {
    return this.snapshots.get(AnalyticsTab.CLIENTS, [period], now, async () =>
      this.count(await this.scope.load(period, now)),
    );
  }

  /** «Популярные услуги» of all businesses or of one kind. */
  services(
    period: AnalyticsPeriod,
    businessType?: BusinessType,
    now = new Date(),
  ): Promise<ServicesSnapshot> {
    const parts = [period, businessType ?? ''];
    return this.snapshots.get(AnalyticsTab.SERVICES, parts, now, async () => {
      const { range, living } = await this.scope.load(period, now);
      const services = await this.popularity.popular(
        idsOf(
          businessType
            ? living.filter((row) => row.businessType === businessType)
            : living,
        ),
        range.firstDay,
        range.lastDay,
        SERVICE_MIN_BUSINESSES,
      );
      return { computedAt: now, range, lists: {}, services };
    });
  }

  private async count({
    now,
    range,
    living,
  }: AnalyticsScope): Promise<ClientsSnapshot> {
    const bookings = await this.activity.bookingsByBrand(
      range.firstDay,
      range.lastDay,
    );
    const rows = byActivity(living);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const lists: AnalyticsLists = {};
    /** Keeps the lists of a breakdown and counts them. */
    const counted = (metric: Metric, groups: Map<string, string[]>) =>
      [...groups].map(([key, ids]) => {
        lists[listKey(metric, key)] = ids;
        return { key, count: ids.length };
      });

    const types = idsBy(rows, ({ businessType }) => businessType ?? NO_DATA);
    counted(Metric.BUSINESS_TYPE, types);
    const inOrder = <T extends { key: string }>(items: T[], order: string[]) =>
      items.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    return {
      computedAt: now,
      range,
      lists,
      businesses: rows.length,
      types: [...types]
        .map(([key, ids]) => {
          const own = ids.map((id) => byId.get(id)!);
          return {
            businessType: key === NO_DATA ? null : (key as BusinessType),
            total: own.length,
            working: own.filter(isWorking).length,
            paying: own.filter(isPayingNow).length,
            bookings: ids.reduce((sum, id) => sum + (bookings.get(id) ?? 0), 0),
          };
        })
        .sort((a, b) => b.total - a.total || b.bookings - a.bookings),
      teamSizes: slices(
        inOrder(
          counted(Metric.TEAM_SIZE, idsBy(rows, teamSizeOf)),
          Object.values(AnalyticsTeamSize),
        ),
        { inOrder: true },
      ),
      locations: slices(
        inOrder(
          counted(Metric.LOCATIONS, idsBy(rows, locationsCountOf)),
          Object.values(AnalyticsLocationsCount),
        ),
        { inOrder: true },
      ),
      cities: slices(counted(Metric.CITY, cityGroups(rows))),
    };
  }
}
