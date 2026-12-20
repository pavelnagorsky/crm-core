import { Injectable } from '@nestjs/common';
import { BookingVisibility } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSessionOccupancyService } from '../../group-sessions/services/read/group-session-occupancy.service.js';
import { LocationHoursService } from '../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationLaunchFacts } from '../interfaces/location-launch-facts.interface.js';
import { LocationOpennessFacts } from '../interfaces/location-openness-facts.interface.js';
import {
  hasWork,
  isLocationOpen,
  publishBlocker,
} from '../rules/location-open.js';

/**
 * Whether guests can book locations online now (docs/booking-network-tech.md, 2.2): publishing, the
 * location lists of network channels and the launch screen read this one rule. A few queries for any
 * number of locations; no cache. Whether a location works is the one rule `hasWork` (docs/companies-groups-tech.md,
 * 4.2), for publishing and «Запуск филиала» alike.
 */
@Injectable()
export class LocationOpennessService {
  constructor(
    private readonly locations: LocationService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
    private readonly hours: LocationHoursService,
    private readonly groupSessions: GroupSessionOccupancyService,
  ) {}

  /** The open locations among `locationIds`; deleted ones are never open. */
  async openLocationIds(locationIds: readonly string[]): Promise<Set<string>> {
    const facts = await this.facts(locationIds);
    return new Set(
      [...facts].filter(([, item]) => isLocationOpen(item)).map(([id]) => id),
    );
  }

  /** Why each active location cannot be published now, null when it can; deleted ones are absent. */
  async publishBlockers(
    locationIds: readonly string[],
  ): Promise<Map<string, BookingPublishBlocker | null>> {
    const facts = await this.facts(locationIds);
    return new Map([...facts].map(([id, item]) => [id, publishBlocker(item)]));
  }

  /** The launch screen of an active location: its blocker and its work by the same rule; null for a deleted one. */
  async launchFacts(locationId: string): Promise<LocationLaunchFacts | null> {
    const facts = (await this.facts([locationId])).get(locationId);
    if (!facts) return null;
    return {
      publishBlocker: publishBlocker(facts),
      hasWork: hasWork(facts.work),
      hasHours: facts.work.hasHours,
      hasUpcomingSessions: facts.work.hasUpcomingSessions,
    };
  }

  private async facts(
    locationIds: readonly string[],
  ): Promise<Map<string, LocationOpennessFacts>> {
    const locations = await this.locations.findActiveByIds(locationIds);
    if (locations.length === 0) return new Map();
    const now = new Date();
    const ids = locations.map((location) => location.id);
    const todayByLocation = new Map(
      locations.map((location) => [
        location.id,
        TimeUtils.zonedDateStr(now, location.timezone),
      ]),
    );
    const [bookable, withShifts, withResources, withHours, withSessions] =
      await Promise.all([
        this.catalog.bookableLocationIds(ids),
        this.staff.locationIdsWithShiftsFrom(todayByLocation),
        this.staff.locationIdsWithBookableResources(ids),
        this.hours.locationIdsWithHoursFrom(todayByLocation),
        this.groupSessions.locationIdsWithUpcoming(ids, now),
      ]);
    return new Map(
      locations.map((location) => [
        location.id,
        {
          closed: location.bookingVisibility === BookingVisibility.PRIVATE,
          hasBookableServices: bookable.has(location.id),
          work: {
            hasShifts: withShifts.has(location.id),
            hasBookableResources: withResources.has(location.id),
            hasHours: withHours.has(location.id),
            hasUpcomingSessions: withSessions.has(location.id),
          },
        },
      ]),
    );
  }
}
