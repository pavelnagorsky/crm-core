import { Module } from '@nestjs/common';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { ClientNotificationsModule } from '../client-notifications/client-notifications.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AbonementNoticesService } from './services/abonement-notices.service.js';

/**
 * The SMS and the email to the client of an abonement about its ending term
 * (docs/loyalty-stage3-api.md, section 11). A module of its own: it needs the booking pages,
 * which the module of the abonement operations does not import.
 */
@Module({
  imports: [
    BookingChannelsModule,
    ClientNotificationsModule,
    LocationModule,
    LoyaltyModule,
    NotificationsModule,
  ],
  providers: [AbonementNoticesService],
})
export class LoyaltyAbonementNoticesModule {}
