import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { YandexGeocoderClient } from '../clients/yandex-geocoder.client.js';
import { YANDEX_GEOCODER_API_KEY_ENV } from '../constants/location-geocode.constants.js';
import { GeocoderStatus } from '../enums/geocoder-status.enum.js';
import { LocationGeocodeResult } from '../enums/location-geocode-result.enum.js';
import { locationGeocodeQuery } from '../rules/location-geocode-query.js';

/**
 * Keeps the coordinates of a location in step with its address. A system field: no domain event,
 * no audit. The HTTP call runs outside any transaction; the write checks that the address is still
 * the one that was looked up.
 */
@Injectable()
export class LocationGeocodingService {
  private readonly logger = new Logger(LocationGeocodingService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly cache: AppCacheService,
    private readonly client: YandexGeocoderClient,
  ) {}

  /** Without a key nothing is looked up, so no location waits for its point. */
  get enabled(): boolean {
    return !!this.apiKey();
  }

  /** A thrown error (network, timeout, 5xx) is for the caller to retry. */
  async geocode(locationId: string): Promise<LocationGeocodeResult> {
    const apiKey = this.apiKey();
    if (!apiKey) return LocationGeocodeResult.SKIPPED;
    const location = await this.db.location.findFirst({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: {
        countryCode: true,
        city: true,
        addressLine: true,
        geocodedQuery: true,
        latitude: true,
        longitude: true,
      },
    });
    if (!location) return LocationGeocodeResult.SKIPPED;
    const query = locationGeocodeQuery(location);
    if (query === null) return this.clear(locationId, location);
    if (query === location.geocodedQuery) return LocationGeocodeResult.SKIPPED;

    const outcome = await this.client.geocode(query, apiKey);
    if (outcome.status === GeocoderStatus.RATE_LIMITED)
      return LocationGeocodeResult.RATE_LIMITED;
    if (outcome.status === GeocoderStatus.REJECTED) {
      this.logger.warn(
        'geocoder key rejected by Yandex (401/403): check YANDEX_GEOCODER_API_KEY and its limits',
      );
      return LocationGeocodeResult.REJECTED;
    }
    const found = outcome.status === GeocoderStatus.FOUND;
    return this.save(
      {
        id: locationId,
        city: location.city,
        addressLine: location.addressLine,
      },
      {
        latitude: found ? (outcome.latitude ?? null) : null,
        longitude: found ? (outcome.longitude ?? null) : null,
        geocodedQuery: query,
      },
    );
  }

  /** The address was erased: coordinates and the looked up text go too. */
  private async clear(
    locationId: string,
    location: {
      city: string | null;
      addressLine: string | null;
      geocodedQuery: string | null;
      latitude: unknown;
      longitude: unknown;
    },
  ): Promise<LocationGeocodeResult> {
    if (
      location.geocodedQuery === null &&
      location.latitude === null &&
      location.longitude === null
    )
      return LocationGeocodeResult.SKIPPED;
    return this.save(
      {
        id: locationId,
        city: location.city,
        addressLine: location.addressLine,
      },
      { latitude: null, longitude: null, geocodedQuery: null },
    );
  }

  /** Writes only while the city and address are still the looked up ones; else a newer event redoes it. */
  private async save(
    expected: { id: string; city: string | null; addressLine: string | null },
    data: {
      latitude: number | null;
      longitude: number | null;
      geocodedQuery: string | null;
    },
  ): Promise<LocationGeocodeResult> {
    const { count } = await this.db.location.updateMany({
      where: { ...expected, ...ACTIVE_LOCATION_WHERE },
      data,
    });
    if (count === 0) return LocationGeocodeResult.SKIPPED;
    await this.cache.invalidate(CacheDependency.locationSettings(expected.id));
    return LocationGeocodeResult.DONE;
  }

  private apiKey(): string | undefined {
    return (
      this.config.get<string>(YANDEX_GEOCODER_API_KEY_ENV)?.trim() || undefined
    );
  }
}
