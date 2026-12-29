/**
 * Looks up the coordinates of active locations whose address was not geocoded yet, or changed since
 * (docs/booking-network-tech.md, section 3):
 *
 *   DATABASE_URL=<url> YANDEX_GEOCODER_API_KEY=<key> yarn locations:geocode
 *
 * One location at a time through the same service as the domain event subscriber, 200 ms apart;
 * stops at the first 429. Safe to repeat: an up to date location is skipped. DATABASE_URL is read
 * from the environment only, never from .env. The app cache of the settings is not reached from
 * here: coordinates show up when its entry expires.
 */
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import axios from 'axios';
import { YandexGeocoderClient } from '../src/modules/location/clients/yandex-geocoder.client.js';
import { LocationGeocodeResult } from '../src/modules/location/enums/location-geocode-result.enum.js';
import { locationCoordinatesPending } from '../src/modules/location/rules/location-geocode-query.js';
import { LocationGeocodingService } from '../src/modules/location/services/location-geocoding.service.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { ACTIVE_LOCATION_WHERE } from '../src/shared/database/fragments/active-business.where.js';

const PAUSE_MS = 200;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log(
      'Usage: DATABASE_URL=<url> YANDEX_GEOCODER_API_KEY=<key> yarn locations:geocode',
    );
    process.exitCode = 1;
    return;
  }
  if (!process.env.YANDEX_GEOCODER_API_KEY?.trim()) {
    console.log('YANDEX_GEOCODER_API_KEY is not set');
    process.exitCode = 1;
    return;
  }
  const db = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  const service = new LocationGeocodingService(
    db as never,
    new ConfigService(),
    { invalidate: async () => undefined } as never,
    new YandexGeocoderClient(new HttpService(axios.create())),
  );
  try {
    const locations = await db.location.findMany({
      where: { ...ACTIVE_LOCATION_WHERE, addressLine: { not: null } },
      select: {
        id: true,
        countryCode: true,
        city: true,
        addressLine: true,
        geocodedQuery: true,
      },
      orderBy: { id: 'asc' },
    });
    const stale = locations.filter(locationCoordinatesPending);
    const counts: Record<string, number> = {};
    for (const location of stale) {
      const result = await service.geocode(location.id);
      counts[result] = (counts[result] ?? 0) + 1;
      if (result === LocationGeocodeResult.RATE_LIMITED) {
        console.log('429 from Yandex: stopped, run again later');
        process.exitCode = 1;
        break;
      }
      if (result === LocationGeocodeResult.REJECTED) {
        console.log('The key was rejected (401/403): stopped');
        process.exitCode = 1;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    console.log(`stale ${stale.length}, results ${JSON.stringify(counts)}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
