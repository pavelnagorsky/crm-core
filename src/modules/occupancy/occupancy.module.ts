import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../bookings/booking-occupancy.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { LocationModule } from '../location/location.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { OccupancyCalculator } from './calculators/occupancy.calculator.js';
import { HoursConflictsController } from './controllers/hours-conflicts.controller.js';
import { HoursConflictService } from './services/hours-conflict.service.js';
import { OccupancyReadService } from './services/occupancy-read.service.js';

@Module({
  imports: [
    BookingOccupancyModule,
    CalendarModule,
    GroupSessionOccupancyModule,
    LocationModule,
    StaffModule,
  ],
  controllers: [HoursConflictsController],
  providers: [OccupancyCalculator, OccupancyReadService, HoursConflictService],
  exports: [OccupancyReadService],
})
export class OccupancyModule {}
