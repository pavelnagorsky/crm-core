import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { BookingPageLinksModule } from '../booking-channels/booking-page-links.module.js';
import { BookingLatenessModule } from '../booking-lateness/booking-lateness.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { BonusProgramModule } from '../loyalty-bonuses/program/bonus-program.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { ClientBotModule } from '../client-bot/client-bot.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { StaffModule } from '../staff/staff.module.js';
import { ClientBotLinksController } from './controllers/client-bot-links.controller.js';
import { PublicBookingBotLinkController } from './controllers/public-booking-bot-link.controller.js';
import { PublicClientBotController } from './controllers/public-client-bot.controller.js';
import { ForgetHandler } from './handlers/forget.handler.js';
import { LateHandler } from './handlers/late.handler.js';
import { OwnVisitsHandler } from './handlers/own-visits.handler.js';
import { PhoneHandler } from './handlers/phone.handler.js';
import { PlacesHandler } from './handlers/places.handler.js';
import { StartHandler } from './handlers/start.handler.js';
import { VisitHandler } from './handlers/visit.handler.js';
import { ClientBotDraftsCron } from './jobs/client-bot-drafts.cron.js';
import { BotDrafts } from './services/bot-drafts.service.js';
import { BotFreeTime } from './services/bot-free-time.service.js';
import { BotGuestPage } from './services/bot-guest-page.service.js';
import { BotGuests } from './services/bot-guests.service.js';
import { BotLinkTargets } from './services/bot-link-targets.service.js';
import { BotOpenings } from './services/bot-openings.service.js';
import { BotPerformers } from './services/bot-performers.service.js';
import { BotPlaces } from './services/bot-places.service.js';
import { BotServices } from './services/bot-services.service.js';
import { BotVisitLimits } from './services/bot-visit-limits.service.js';
import { LastVisits } from './services/last-visits.service.js';
import { OwnVisits } from './services/own-visits.service.js';
import { PlaceGuide } from './services/place-guide.service.js';
import { PublicBots } from './services/public-bots.service.js';
import { VisitBooking } from './services/visit-booking.service.js';
import { VisitCards } from './services/visit-cards.service.js';
import { LateAnswerSubscriber } from './subscribers/late-answer.subscriber.js';

/** Booking in the bots of salons with buttons: times, the card, own bookings, contacts. Knows nothing of the AI. */
@Module({
  imports: [
    BillingCoreModule,
    BookingChannelsModule,
    BookingLatenessModule,
    BookingPageLinksModule,
    BookingsModule,
    BonusProgramModule,
    BrandModule,
    CalendarModule,
    ClientBotModule,
    ClientsModule,
    LocationModule,
    LoyaltyModule,
    ServiceCatalogModule,
    StaffModule,
  ],
  controllers: [
    ClientBotLinksController,
    PublicBookingBotLinkController,
    PublicClientBotController,
  ],
  providers: [
    BotDrafts,
    BotFreeTime,
    BotGuestPage,
    BotGuests,
    BotLinkTargets,
    BotOpenings,
    BotPerformers,
    BotPlaces,
    BotServices,
    BotVisitLimits,
    ClientBotDraftsCron,
    ForgetHandler,
    LastVisits,
    LateAnswerSubscriber,
    LateHandler,
    OwnVisits,
    OwnVisitsHandler,
    PhoneHandler,
    PlaceGuide,
    PlacesHandler,
    PublicBots,
    StartHandler,
    VisitBooking,
    VisitCards,
    VisitHandler,
  ],
  exports: [
    BotFreeTime,
    BotGuests,
    BotPlaces,
    BotServices,
    OwnVisits,
    PlaceGuide,
    VisitBooking,
  ],
})
export class ClientBotBookingModule {}
