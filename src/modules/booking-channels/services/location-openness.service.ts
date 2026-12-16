import { Injectable } from '@nestjs/common';
import { BookingVisibility } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationOpennessFacts } from '../interfaces/location-openness-facts.interface.js';
import { isLocationOpen, publishBlocker } from '../rules/location-open.js';

/**
 * Whether guests can book locations online now (docs/booking-network-tech.md, 2.2): publishing, the
 * location lists of network channels and the launch screen read this one rule. Three queries for any
 * number of locations; no cache.
 */
@Injectable()
export class LocationOpennessService {
  constructor(
    private readonly locations: LocationService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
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

  private async facts(
    locationIds: readonly string[],
  ): Promise<Map<string, LocationOpennessFacts>> {
    const locations = await this.locations.findActiveByIds(locationIds);
    if (locations.length === 0) return new Map();
    const now = new Date();
    const ids = locations.map((location) => location.id);
    const [bookable, withShifts] = await Promise.all([
      this.catalog.bookableLocationIds(ids),
      this.staff.locationIdsWithShiftsFrom(
        new Map(
          locations.map((location) => [
            location.id,
            TimeUtils.zonedDateStr(now, location.timezone),
          ]),
        ),
      ),
    ]);
    return new Map(
      locations.map((location) => [
        location.id,
        {
          closed: location.bookingVisibility === BookingVisibility.PRIVATE,
          hasBookableServices: bookable.has(location.id),
          hasShifts: withShifts.has(location.id),
        },
      ]),
    );
  }
}
