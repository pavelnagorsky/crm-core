import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { BookingPageLinksModule } from '../booking-channels/booking-page-links.module.js';
import { BookingsModule } from '../bookings/bookings.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { PhoneVerificationModule } from '../phone-verification/phone-verification.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { ServiceCatalogModule } from '../services/catalog/service-catalog.module.js';
import { PublicGuestPageController } from './controllers/public-guest-page.controller.js';
import { GuestPageService } from './services/guest-page.service.js';

/** «Мои записи и бонусы» of a client (docs/guest-page-api.md): one read put together from the modules that own its parts. */
@Module({
  imports: [
    BillingCoreModule,
    BookingChannelsModule,
    BookingPageLinksModule,
    BookingsModule,
    ClientsModule,
    LocationModule,
    LoyaltyModule,
    PhoneVerificationModule,
    ReviewsModule,
    ServiceCatalogModule,
  ],
  controllers: [PublicGuestPageController],
  providers: [GuestPageService],
})
export class GuestPageModule {}
