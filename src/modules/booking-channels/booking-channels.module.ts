import { Module } from '@nestjs/common';
import { AppCacheModule } from '../../shared/cache/app-cache.module.js';
import { BookingsAggregatesModule } from '../bookings/aggregates/bookings-aggregates.module.js';
import { BookingTrafficModule } from '../booking-traffic/booking-traffic.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BonusProgramModule } from '../loyalty-bonuses/program/bonus-program.module.js';
import { FilesModule } from '../files/files.module.js';
import { GroupSessionOccupancyModule } from '../group-sessions/group-session-occupancy.module.js';
import { GroupSessionsModule } from '../group-sessions/group-sessions.module.js';
import { LocationModule } from '../location/location.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { BookingPagesController } from './controllers/booking-pages.controller.js';
import { BookingPalettesController } from './controllers/booking-palettes.controller.js';
import { BookingWidgetsController } from './controllers/booking-widgets.controller.js';
import { PublicBookingChannelEventsController } from './controllers/public-booking-channel-events.controller.js';
import { PublicBookingChannelsController } from './controllers/public-booking-channels.controller.js';
import { PublicBookingCreateController } from './controllers/public-booking-create.controller.js';
import { PublicClientBookingController } from './controllers/public-client-booking.controller.js';
import { PublicWaitlistController } from './controllers/public-waitlist.controller.js';
import { ClientBookingChannelService } from './services/client-booking-channel.service.js';
import { ClientBookingViewService } from './services/client-booking-view.service.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { ClientBotModule } from '../client-bot/client-bot.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { BookingChannelAttributionService } from './services/booking-channel-attribution.service.js';
import { BookingChannelPublishService } from './services/booking-channel-publish.service.js';
import { BookingChannelStatsService } from './services/booking-channel-stats.service.js';
import { BookingPagesService } from './services/booking-pages.service.js';
import { BookingWidgetsService } from './services/booking-widgets.service.js';
import { BookingPageDraftSubscriber } from './subscribers/booking-page-draft.subscriber.js';
import { ChannelMembershipSubscriber } from './subscribers/channel-membership.subscriber.js';
import { PublicPageListCacheSubscriber } from './subscribers/public-page-list-cache.subscriber.js';
import { BookingPageLinksModule } from './booking-page-links.module.js';
import { ChannelMembersService } from './services/channel-members.service.js';
import { ChannelResponseContextService } from './services/channel-response-context.service.js';
import { LocationOpennessService } from './services/location-openness.service.js';
import { PublicChannelResponseService } from './services/public-channel-response.service.js';
import { StaffModule } from '../staff/staff.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { MailingAvailabilityModule } from '../mailings/availability/mailing-availability.module.js';

@Module({
  imports: [
    AppCacheModule,
    LocationModule,
    GroupSessionOccupancyModule,
    GroupSessionsModule,
    ServiceCatalogModule,
    FilesModule,
    BookingsModule,
    BookingsAggregatesModule,
    BookingTrafficModule,
    BonusProgramModule,
    ReviewsModule,
    StaffModule,
    LoyaltyModule,
    ClientBotModule,
    ClientNotificationsModule,
    ClientsModule,
    MailingAvailabilityModule,
    BookingPageLinksModule,
  ],
  controllers: [
    PublicBookingChannelEventsController,
    BookingPalettesController,
    BookingPagesController,
    BookingWidgetsController,
    PublicBookingChannelsController,
    PublicBookingCreateController,
    PublicClientBookingController,
    PublicWaitlistController,
  ],
  providers: [
    BookingChannelStatsService,
    BookingPagesService,
    BookingWidgetsService,
    BookingChannelPublishService,
    BookingChannelAttributionService,
    BookingPageDraftSubscriber,
    ChannelMembershipSubscriber,
    PublicPageListCacheSubscriber,
    ChannelMembersService,
    LocationOpennessService,
    ChannelResponseContextService,
    PublicChannelResponseService,
    ClientBookingChannelService,
    ClientBookingViewService,
  ],
  exports: [
    BookingChannelAttributionService,
    BookingPagesService,
    LocationOpennessService,
  ],
})
export class BookingChannelsModule {}
