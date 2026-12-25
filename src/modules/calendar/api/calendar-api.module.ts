import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../../bookings/booking-occupancy.module.js';
import { BookingsModule } from '../../bookings/bookings.module.js';
import { ClientNotificationsModule } from '../../client-notifications/client-notifications.module.js';
import { GroupSessionOccupancyModule } from '../../group-sessions/group-session-occupancy.module.js';
import { LocationModule } from '../../location/location.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { CalendarModule } from '../calendar.module.js';
import { OccupancyModule } from '../../occupancy/occupancy.module.js';
import { CalendarViewFacade } from './calendar-view.facade.js';
import { CalendarController } from './controllers/calendar.controller.js';
import { DayBoardController } from './controllers/day-board.controller.js';
import { DayBoardService } from './services/day-board.service.js';
import { MovePreviewService } from './services/move-preview.service.js';

@Module({
  imports: [
    CalendarModule,
    BookingsModule,
    BookingOccupancyModule,
    GroupSessionOccupancyModule,
    LocationModule,
    OccupancyModule,
    ClientNotificationsModule,
    StaffModule,
  ],
  controllers: [CalendarController, DayBoardController],
  providers: [CalendarViewFacade, DayBoardService, MovePreviewService],
  exports: [CalendarViewFacade, DayBoardService],
})
export class CalendarApiModule {}
