import { Module } from '@nestjs/common';
import { BookingOccupancyService } from './services/read/booking-occupancy.service.js';

/**
 * The time visits take, read by calendar availability. Bookings own the table; calendar
 * imports this module instead of bookings, which itself imports calendar.
 */
@Module({
  providers: [BookingOccupancyService],
  exports: [BookingOccupancyService],
})
export class BookingOccupancyModule {}
