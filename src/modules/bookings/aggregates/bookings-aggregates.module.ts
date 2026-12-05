import { Module } from '@nestjs/common';
import { LocationModule } from '../../location/location.module.js';
import { BookingsAggregatesService } from './services/bookings-aggregates.service.js';
import { ClientAcquisitionReadService } from './services/client-acquisition-read.service.js';
import { ClientBookingStatsService } from './services/client-booking-stats.service.js';

@Module({
  imports: [LocationModule],
  providers: [
    BookingsAggregatesService,
    ClientAcquisitionReadService,
    ClientBookingStatsService,
  ],
  exports: [
    BookingsAggregatesService,
    ClientAcquisitionReadService,
    ClientBookingStatsService,
  ],
})
export class BookingsAggregatesModule {}
