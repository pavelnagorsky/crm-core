import { Module } from '@nestjs/common';
import { BookingChannelsModule } from '../../booking-channels/booking-channels.module.js';
import { LocationModule } from '../../location/location.module.js';
import { LoyaltyModule } from '../../loyalty/loyalty.module.js';
import { NotificationsModule } from '../../notifications/notifications.module.js';
import { ClientNotificationsModule } from '../client-notifications.module.js';
import { AbonementNoticesService } from './services/abonement-notices.service.js';
import { CertificateNoticesService } from './services/certificate-notices.service.js';

/**
 * SMS and emails to the client about a certificate and an abonement (docs/loyalty-stage1-api.md,
 * section 9; docs/loyalty-stage3-api.md, section 11): the link an administrator sends, and the
 * notices loyalty events trigger. A module of its own inside client notifications: it needs the
 * booking pages, and their module imports bookings, which import client notifications.
 */
@Module({
  imports: [
    BookingChannelsModule,
    ClientNotificationsModule,
    LocationModule,
    LoyaltyModule,
    NotificationsModule,
  ],
  providers: [AbonementNoticesService, CertificateNoticesService],
  exports: [CertificateNoticesService],
})
export class ClientLoyaltyNoticesModule {}
