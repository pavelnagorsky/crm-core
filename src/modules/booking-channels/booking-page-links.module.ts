import { Module } from '@nestjs/common';
import { BookingPageLinksService } from './services/booking-page-links.service.js';

/**
 * Links to the booking of a location. Its own module: notices, mailings and certificates need the
 * links, while BookingChannelsModule depends on client notifications.
 */
@Module({
  providers: [BookingPageLinksService],
  exports: [BookingPageLinksService],
})
export class BookingPageLinksModule {}
