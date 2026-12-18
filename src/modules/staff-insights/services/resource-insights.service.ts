import { Injectable } from '@nestjs/common';
import { StaffStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ResourceAggregatesService } from '../../bookings/aggregates/services/resource-aggregates.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { OccupancyReadService } from '../../occupancy/services/occupancy-read.service.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { ResourceInsight } from '../interfaces/resource-insight.interface.js';

/**
 * Load and revenue of resources (docs/resources-rental-tech.md, 8.7). The load is the occupancy of
 * the dashboard with scope RESOURCES, the revenue sums the lines of kind RESOURCE.
 */
@Injectable()
export class ResourceInsightsService {
  constructor(
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly occupancy: OccupancyReadService,
    private readonly resources: ResourceAggregatesService,
  ) {}

  /** Active resources plus inactive ones that worked in the period, by name. */
  async get(
    locationId: string,
    from: string,
    to: string,
  ): Promise<ResourceInsight[]> {
    const { timezone } = await this.locations.getLocale(locationId);
    const [members, load, performance] = await Promise.all([
      this.staff.listInLocation(locationId, StaffScope.RESOURCES),
      this.occupancy.calculateRange(
        locationId,
        from,
        to,
        undefined,
        StaffScope.RESOURCES,
      ),
      this.resources.performance({
        locationIds: [locationId],
        from: TimeUtils.zonedDateStart(from, timezone),
        to: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(to, 1), timezone),
      }),
    ]);
    const money = new Map(performance.map((row) => [row.staffId, row]));
    return members.flatMap((member) => {
      const metrics = load.result.byStaff[member.id];
      const row = money.get(member.id);
      const insight: ResourceInsight = {
        staffId: member.id,
        name: member.name,
        bookedMinutes: metrics?.bookedMinutes ?? 0,
        openMinutes: metrics?.capacityMinutes ?? 0,
        load: Math.round(metrics?.pct ?? 0),
        revenue: row?.revenue ?? MoneyUtils.decimal(0),
        visits: row?.visits ?? 0,
      };
      const worked = insight.openMinutes > 0 || insight.visits > 0;
      return member.status === StaffStatus.ACTIVE || worked ? [insight] : [];
    });
  }
}
