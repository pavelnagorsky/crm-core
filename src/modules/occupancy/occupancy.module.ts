import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../bookings/booking-occupancy.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { LocationModule } from '../location/location.module.js';
import { OccupancyCalculator } from './calculators/occupancy.calculator.js';
import { OccupancyReadService } from './services/occupancy-read.service.js';

@Module({
  imports: [BookingOccupancyModule, CalendarModule, LocationModule],
  providers: [OccupancyCalculator, OccupancyReadService],
  exports: [OccupancyReadService],
})
export class OccupancyModule {}
