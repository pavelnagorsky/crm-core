import { Module } from '@nestjs/common';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { CalendarApiModule } from '../calendar/api/calendar-api.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { ClientFinderModule } from '../clients/finder/client-finder.module.js';
import { LocationModule } from '../location/location.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { TeamBotInvitesController } from './controllers/team-bot-invites.controller.js';
import { ClientInviteMarksCron } from './jobs/client-invite-marks.cron.js';
import { ClientInviteMarks } from './services/client-invite-marks.service.js';
import { TeamBotInvites } from './services/team-bot-invites.service.js';

/** «Кого позвать» of the team bot. */
@Module({
  imports: [
    BookingsAggregatesModule,
    BrandModule,
    CalendarApiModule,
    ClientFinderModule,
    ClientsModule,
    LocationModule,
    StaffModule,
    TelegramModule,
  ],
  controllers: [TeamBotInvitesController],
  providers: [ClientInviteMarks, ClientInviteMarksCron, TeamBotInvites],
})
export class TeamBotInvitesModule {}
