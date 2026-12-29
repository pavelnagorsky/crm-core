import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientBotConversationsModule } from '../client-bot-conversations/client-bot-conversations.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { ClientFinderModule } from '../clients/finder/client-finder.module.js';
import { LocationModule } from '../location/location.module.js';
import { TeamBotBookingModule } from '../team-bot-booking/team-bot-booking.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { StaffNotificationsModule } from '../staff-notifications/staff-notifications.module.js';
import { TelegramModule } from '../telegram/telegram.module.js';
import { TeamBotAttentionController } from './controllers/team-bot-attention.controller.js';
import { TeamBotClientsController } from './controllers/team-bot-clients.controller.js';
import { OpenedClientCardBuilder } from './services/opened-client-card.builder.js';
import { TeamBotAttentionService } from './services/team-bot-attention.service.js';
import { TeamBotClientsService } from './services/team-bot-clients.service.js';

/**
 * What the buttons of the team bot need besides the cabinet's own addresses: the client search and card, and how many
 * requests and questions wait (docs/telegram-bot-api.md).
 */
@Module({
  imports: [
    AccessModule,
    BookingsModule,
    ClientBotConversationsModule,
    ClientFinderModule,
    ClientsModule,
    LocationModule,
    StaffModule,
    StaffNotificationsModule,
    TeamBotBookingModule,
    TelegramModule,
  ],
  controllers: [TeamBotAttentionController, TeamBotClientsController],
  providers: [
    OpenedClientCardBuilder,
    TeamBotAttentionService,
    TeamBotClientsService,
  ],
})
export class TeamBotModule {}
