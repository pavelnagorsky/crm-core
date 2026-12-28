import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import { LocationOpennessService } from '../booking-channels/services/location-openness.service.js';
import { LocationService } from '../location/services/location.service.js';
import { ServiceCatalogFacade } from '../services/catalog/service-catalog.facade.js';
import { StaffService } from '../staff/services/staff.service.js';
import { LaunchStepsDto } from './dto/launch-steps.dto.js';
import { LocationLaunchDate } from './interfaces/location-launch-date.interface.js';
import { LocationSetupService } from './services/location-setup.service.js';

/** How far businesses got with the launch of their locations. */
@Injectable()
export class LocationSetupFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly openness: LocationOpennessService,
    private readonly setup: LocationSetupService,
  ) {}

  async launches(brandIds: readonly string[]): Promise<LocationLaunchDate[]> {
    const rows = await this.db.locationLaunch.findMany({
      where: { location: { brandId: { in: [...brandIds] } } },
      select: {
        locationId: true,
        launchedAt: true,
        location: { select: { brandId: true } },
      },
    });
    return rows.map(({ location, ...row }) => ({
      ...row,
      brandId: location.brandId,
    }));
  }

  /** The steps of the launch screen, for a few locations (one business). Closed locations are absent. */
  async steps(
    locationIds: readonly string[],
  ): Promise<Map<string, LaunchStepsDto>> {
    const now = new Date();
    const locations = await this.locations.findActiveByIds(locationIds);
    const entries = await Promise.all(
      locations.map(async ({ id, timezone }) => {
        const [staff, services, openness] = await Promise.all([
          this.staff.setupFacts(id, TimeUtils.zonedDateStr(now, timezone)),
          this.catalog.mediaCounts(id),
          this.openness.launchFacts(id),
        ]);
        return [id, this.setup.launchSteps(staff, services, openness)] as const;
      }),
    );
    return new Map(entries);
  }
}
