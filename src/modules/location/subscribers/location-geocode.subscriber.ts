import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { LOCATION_GEOCODE_QUEUE } from '../constants/location-geocode.constants.js';
import { LocationGeocodeResult } from '../enums/location-geocode-result.enum.js';
import { LocationCreated, LocationUpdated } from '../events/location.events.js';
import { LocationGeocodingService } from '../services/location-geocoding.service.js';

/**
 * A created or edited location gets coordinates of its address for the map. An event that changed
 * nothing of the address finds the coordinates up to date and does nothing.
 */
@Injectable()
@DomainEventSubscriber(LOCATION_GEOCODE_QUEUE)
export class LocationGeocodeSubscriber {
  constructor(private readonly geocoding: LocationGeocodingService) {}

  @OnDomainEvent(LocationCreated, LocationUpdated)
  async onLocationChanged(
    event: DomainEventMessage<{ locationId: string }>,
  ): Promise<void> {
    const result = await this.geocoding.geocode(event.data.locationId);
    // 429: the job fails, pg-boss retries it later with a delay.
    if (result === LocationGeocodeResult.RATE_LIMITED)
      throw new Error('Yandex geocoder rate limit (429)');
  }
}
