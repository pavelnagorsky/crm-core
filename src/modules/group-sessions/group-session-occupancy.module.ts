import { Module } from '@nestjs/common';
import { GroupSessionOccupancyService } from './services/read/group-session-occupancy.service.js';

/** The time group sessions take, read by calendar availability (as BookingOccupancyModule for visits). */
@Module({
  providers: [GroupSessionOccupancyService],
  exports: [GroupSessionOccupancyService],
})
export class GroupSessionOccupancyModule {}
