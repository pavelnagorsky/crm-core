import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../bookings/booking-occupancy.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { LocationModule } from '../location/location.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { CalendarCalculator } from './calculators/calendar.calculator.js';
import { SlotEngine } from './calculators/slot-engine.js';
import { CalendarFacade } from './calendar.facade.js';
import { AvailabilityLoader } from './services/availability/availability-loader.service.js';
import { CalendarAvailabilityService } from './services/availability/calendar-availability.service.js';
import { StaffDayLock } from './services/availability/staff-day-lock.service.js';
import { SlotSelectionService } from './services/availability/slot-selection.service.js';
import { CalendarBlockAccessService } from './services/events/calendar-block-access.service.js';
import { BlockIntervalService } from './services/events/block-interval.service.js';
import { CalendarEventService } from './services/events/calendar-event.service.js';
import { CalendarViewBuilderService } from './services/view/calendar-view-builder.service.js';
import { WorkingTimeService } from './services/availability/working-time.service.js';

@Module({
  imports: [
    BookingOccupancyModule,
    GroupSessionOccupancyModule,
    LocationModule,
    StaffModule,
    ServiceCatalogModule,
  ],
  providers: [
    CalendarFacade,
    CalendarCalculator,
    SlotEngine,
    AvailabilityLoader,
    SlotSelectionService,
    CalendarAvailabilityService,
    CalendarEventService,
    CalendarBlockAccessService,
    BlockIntervalService,
    CalendarViewBuilderService,
    WorkingTimeService,
    StaffDayLock,
  ],
  exports: [CalendarFacade, CalendarBlockAccessService, StaffDayLock],
})
export class CalendarModule {}
