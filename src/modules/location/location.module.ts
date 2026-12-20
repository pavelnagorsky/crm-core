import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingDeletionPolicyModule } from '../bookings/deletion-policy/booking-deletion-policy.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { LocationController } from './controllers/location.controller.js';
import { LocationHoursController } from './hours/controllers/location-hours.controller.js';
import { LocationHoursService } from './hours/services/location-hours.service.js';
import { YandexGeocoderClient } from './clients/yandex-geocoder.client.js';
import { LocationGeocodingService } from './services/location-geocoding.service.js';
import { LocationService } from './services/location.service.js';
import { LocationGeocodeSubscriber } from './subscribers/location-geocode.subscriber.js';

@Module({
  imports: [
    AppCacheModule,
    BrandModule,
    BookingDeletionPolicyModule,
    GroupSessionOccupancyModule,
    BillingCoreModule,
    HttpModule,
  ],
  controllers: [LocationController, LocationHoursController],
  providers: [
    LocationService,
    LocationHoursService,
    YandexGeocoderClient,
    LocationGeocodingService,
    LocationGeocodeSubscriber,
  ],
  exports: [LocationService, LocationHoursService],
})
export class LocationModule {}
