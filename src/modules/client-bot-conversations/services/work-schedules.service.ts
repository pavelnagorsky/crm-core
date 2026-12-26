import { Injectable } from '@nestjs/common';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';

/** Without hours the rules count by the clock: the location of an old conversation may be gone. */
const NO_LOCATION: WorkSchedule = {
  hours: { week: [], overrides: [] },
  timezone: 'UTC',
};

/** Working hours of the location of a conversation. */
@Injectable()
export class WorkSchedules {
  constructor(
    private readonly locations: LocationService,
    private readonly hours: LocationHoursService,
  ) {}

  /** Each location is read once. */
  async byLocation(
    locationIds: readonly (string | null)[],
  ): Promise<Map<string | null, WorkSchedule>> {
    return new Map(
      await Promise.all(
        [...new Set(locationIds)].map(
          async (id) => [id, await this.of(id)] as const,
        ),
      ),
    );
  }

  /** Read before a transaction, never in one. */
  async of(locationId: string | null): Promise<WorkSchedule> {
    if (!locationId) return NO_LOCATION;
    const locale = (await this.locations.getLocalesByIds([locationId])).get(
      locationId,
    );
    if (!locale) return NO_LOCATION;
    return {
      hours: await this.hours.read(locationId),
      timezone: locale.timezone,
    };
  }
}
