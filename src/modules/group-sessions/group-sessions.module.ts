import { Module } from '@nestjs/common';
import { BookingOccupancyModule } from '../bookings/booking-occupancy.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { LocationModule } from '../location/location.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { GroupSeriesFacade } from './group-series.facade.js';
import { GroupWaitlistFacade } from './group-waitlist.facade.js';
import { GroupWaitlistRetention } from './services/write/group-waitlist-retention.service.js';
import { GroupSessionsFacade } from './group-sessions.facade.js';
import { GroupSessionsController } from './controllers/group-sessions.controller.js';
import { GroupSessionsCron } from './jobs/group-sessions.cron.js';
import { GroupSessionEventsService } from './services/events/group-session-events.service.js';
import { GroupSessionAttentionService } from './services/read/group-session-attention.service.js';
import { GroupSessionPreviewService } from './services/read/group-session-preview.service.js';
import { GroupSeriesGenerator } from './services/write/group-series-generator.service.js';
import { GroupSessionAudit } from './services/write/group-session-audit.service.js';
import { GroupSessionCancelService } from './services/write/group-session-cancel.service.js';
import { GroupSessionCanceller } from './services/write/group-session-canceller.service.js';
import { GroupSessionChecks } from './services/write/group-session-checks.service.js';
import { GroupSessionCreateService } from './services/write/group-session-create.service.js';
import { GroupSessionEditPlanner } from './services/write/group-session-edit-planner.service.js';
import { GroupSessionLocks } from './services/write/group-session-locks.service.js';
import { GroupSessionPlanner } from './services/write/group-session-planner.service.js';
import { GroupSessionStore } from './services/write/group-session-store.service.js';
import { GroupSessionUpdateService } from './services/write/group-session-update.service.js';

/**
 * Group sessions and their series. Never imports bookings: what happens to the participants after
 * a change is a reaction of bookings to the events (docs/companies-groups-tech.md, 4.1).
 */
@Module({
  imports: [
    BookingOccupancyModule,
    CalendarModule,
    LocationModule,
    ServiceCatalogModule,
    StaffModule,
  ],
  controllers: [GroupSessionsController],
  providers: [
    GroupSessionPlanner,
    GroupSessionChecks,
    GroupSessionStore,
    GroupSessionEventsService,
    GroupSessionCreateService,
    GroupSessionLocks,
    GroupSessionEditPlanner,
    GroupSessionAudit,
    GroupSessionCanceller,
    GroupSessionUpdateService,
    GroupSessionCancelService,
    GroupSessionPreviewService,
    GroupSessionAttentionService,
    GroupSeriesGenerator,
    GroupSessionsCron,
    GroupWaitlistRetention,
    GroupSessionsFacade,
    GroupSeriesFacade,
    GroupWaitlistFacade,
  ],
  exports: [GroupSessionsFacade, GroupSeriesFacade, GroupWaitlistFacade],
})
export class GroupSessionsModule {}
