import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { CalendarApiModule } from '../calendar/api/calendar-api.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { ClientFinderModule } from '../clients/finder/client-finder.module.js';
import { LocationModule } from '../location/location.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { BookingDraftsController } from './controllers/booking-drafts.controller.js';
import { BookingDraftsCron } from './jobs/booking-drafts.cron.js';
import { BookingDraftContexts } from './services/booking-draft-contexts.service.js';
import { BookingDraftRows } from './services/booking-draft-rows.service.js';
import { BookingDraftViews } from './services/booking-draft-views.service.js';
import { BookingDrafts } from './services/booking-drafts.service.js';
import { DraftAnswers } from './services/draft-answers.service.js';
import { DraftCatalogs } from './services/draft-catalogs.service.js';
import { DraftChecks } from './services/draft-checks.service.js';
import { DraftClients } from './services/draft-clients.service.js';
import { DraftServiceChoice } from './services/draft-service-choice.service.js';
import { DraftTimes } from './services/draft-times.service.js';
import { DraftVisits } from './services/draft-visits.service.js';

/** «Записать» of the team bot: a booking made step by step, by the rules of the booking window of the cabinet. */
@Module({
  imports: [
    BookingsModule,
    CalendarApiModule,
    ClientFinderModule,
    ClientNotificationsModule,
    ClientsModule,
    LocationModule,
    ServiceCatalogModule,
    StaffModule,
    TelegramModule,
  ],
  controllers: [BookingDraftsController],
  providers: [
    BookingDraftContexts,
    BookingDraftRows,
    BookingDrafts,
    BookingDraftsCron,
    BookingDraftViews,
    DraftAnswers,
    DraftCatalogs,
    DraftChecks,
    DraftClients,
    DraftServiceChoice,
    DraftTimes,
    DraftVisits,
  ],
  exports: [BookingDraftRows],
})
export class TeamBotBookingModule {}
