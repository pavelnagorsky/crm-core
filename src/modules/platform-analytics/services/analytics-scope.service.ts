import { Injectable } from '@nestjs/common';
import { PlatformBusinessRowsService } from '../../platform-businesses/services/platform-business-rows.service.js';
import { PlatformRegistrationsService } from '../../platform-users/services/platform-registrations.service.js';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsScope } from '../interfaces/analytics-scope.interface.js';
import { analyticsRange } from '../rules/analytics-range.js';

/** Whom and what days every tab counts. */
@Injectable()
export class AnalyticsScopeService {
  constructor(
    private readonly businesses: PlatformBusinessRowsService,
    private readonly registrations: PlatformRegistrationsService,
  ) {}

  async load(period: AnalyticsPeriod, now: Date): Promise<AnalyticsScope> {
    const rows = await this.businesses.load(undefined, now);
    const businesses = rows.filter((row) => !row.profile?.isTest);
    const testBrandIds = rows
      .filter((row) => row.profile?.isTest)
      .map(({ id }) => id);
    const start =
      period === AnalyticsPeriod.ALL
        ? await this.start(businesses, testBrandIds)
        : null;
    return {
      now,
      range: analyticsRange(period, now, start ?? now),
      businesses,
      living: businesses.filter((row) => !row.deletedAt),
      testBrandIds,
    };
  }

  /** The first registration or business. */
  private async start(
    businesses: AnalyticsScope['businesses'],
    testBrandIds: string[],
  ): Promise<Date | null> {
    const first = await this.registrations.firstCreatedAt({
      admins: false,
      exceptOnlyInBrands: testBrandIds,
    });
    return [first, ...businesses.map(({ createdAt }) => createdAt)].reduce(
      (min, date) => (date && (!min || date < min) ? date : min),
      null,
    );
  }
}
