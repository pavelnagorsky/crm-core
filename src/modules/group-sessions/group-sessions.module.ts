import { Module } from '@nestjs/common';
import { CalendarModule } from '../calendar/calendar.module.js';
import { LocationModule } from '../location/location.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { GroupSessionsController } from './controllers/group-sessions.controller.js';
import { GroupSessionsCron } from './jobs/group-sessions.cron.js';
import { GroupSessionEventsService } from './services/events/group-session-events.service.js';
import { GroupSeriesGenerator } from './services/write/group-series-generator.service.js';
import { GroupSessionChecks } from './services/write/group-session-checks.service.js';
import { GroupSessionCreateService } from './services/write/group-session-create.service.js';
import { GroupSessionPlanner } from './services/write/group-session-planner.service.js';
import { GroupSessionStore } from './services/write/group-session-store.service.js';

/**
 * Group sessions and their series. Never imports bookings: what happens to the participants after
 * a change is a reaction of bookings to the events (docs/companies-groups-tech.md, 4.1).
 */
@Module({
  imports: [CalendarModule, LocationModule, ServiceCatalogModule, StaffModule],
  controllers: [GroupSessionsController],
  providers: [
    GroupSessionPlanner,
    GroupSessionChecks,
    GroupSessionStore,
    GroupSessionEventsService,
    GroupSessionCreateService,
    GroupSeriesGenerator,
    GroupSessionsCron,
  ],
})
export class GroupSessionsModule {}
