import { Module } from '@nestjs/common';
import { BookingReachService } from './services/booking-reach.service.js';

/**
 * The mark «the client did not get the message» of a booking. Bookings own the table; client notifications import this
 * module instead of bookings, which itself imports them.
 */
@Module({
  providers: [BookingReachService],
  exports: [BookingReachService],
})
export class BookingReachModule {}
