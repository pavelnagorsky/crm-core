import { Module } from '@nestjs/common';
import { BookingChannelsModule } from '../../booking-channels/booking-channels.module.js';
import { LocationModule } from '../../location/location.module.js';
import { ClientsModule } from '../../clients/clients.module.js';
import { LoyaltyModule } from '../../loyalty/loyalty.module.js';
import { BonusProgramModule } from '../../loyalty-bonuses/program/bonus-program.module.js';
import { NotificationsModule } from '../../notifications/notifications.module.js';
import { ClientNotificationsModule } from '../client-notifications.module.js';
import { AbonementNoticesService } from './services/abonement-notices.service.js';
import { BonusNoticesService } from './services/bonus-notices.service.js';
import { CertificateNoticesService } from './services/certificate-notices.service.js';

/**
 * SMS and emails to the client about a certificate, an abonement and bonuses (docs/loyalty-stage1-api.md,
 * section 9; docs/loyalty-stage3-api.md, section 11; docs/loyalty-stage2-api.md, section 12): the link an administrator sends, and the
 * notices loyalty events trigger. A module of its own inside client notifications: it needs the
 * booking pages, and their module imports bookings, which import client notifications.
 */
@Module({
  imports: [
    BonusProgramModule,
    BookingChannelsModule,
    ClientNotificationsModule,
    ClientsModule,
    LocationModule,
    LoyaltyModule,
    NotificationsModule,
  ],
  providers: [AbonementNoticesService, BonusNoticesService, CertificateNoticesService],
  exports: [CertificateNoticesService],
})
export class ClientLoyaltyNoticesModule {}
