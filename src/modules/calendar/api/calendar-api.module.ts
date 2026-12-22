import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../../bookings/booking-occupancy.module.js';
import { BookingsModule } from '../../bookings/bookings.module.js';
import { GroupSessionOccupancyModule } from '../../group-sessions/group-session-occupancy.module.js';
import { LocationModule } from '../../location/location.module.js';
import { CalendarModule } from '../calendar.module.js';
import { OccupancyModule } from '../../occupancy/occupancy.module.js';
import { CalendarViewFacade } from './calendar-view.facade.js';
import { CalendarController } from './controllers/calendar.controller.js';

@Module({
  imports: [
    CalendarModule,
    BookingsModule,
    BookingOccupancyModule,
    GroupSessionOccupancyModule,
    LocationModule,
    OccupancyModule,
  ],
  controllers: [CalendarController],
  providers: [CalendarViewFacade],
  exports: [CalendarViewFacade],
})
export class CalendarApiModule {}
