import { Module } from '@nestjs/common';
import { LocationModule } from '../../location/location.module.js';
import { BookingsAggregatesService } from './services/bookings-aggregates.service.js';
import { ClientBookingStatsService } from './services/client-booking-stats.service.js';

@Module({
  imports: [LocationModule],
  providers: [BookingsAggregatesService, ClientBookingStatsService],
  exports: [BookingsAggregatesService, ClientBookingStatsService],
})
export class BookingsAggregatesModule {}
