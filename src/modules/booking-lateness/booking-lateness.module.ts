import { Module } from '@nestjs/common';
import { BookingVisitsModule } from '../bookings/visits/booking-visits.module.js';
import { DomainEventsModule } from '../domain-events/domain-events.module.js';
import { BookingLatenessService } from './services/booking-lateness.service.js';

/** A client is late and the salon answers: between the bot of clients and the notifications of the team. */
@Module({
  imports: [DomainEventsModule, BookingVisitsModule],
  providers: [BookingLatenessService],
  exports: [BookingLatenessService],
})
export class BookingLatenessModule {}
