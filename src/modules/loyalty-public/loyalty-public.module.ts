import { Module } from '@nestjs/common';
import { BookingChannelsModule } from '../booking-channels/booking-channels.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { LocationModule } from '../location/location.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { BonusProgramModule } from '../loyalty-bonuses/program/bonus-program.module.js';
import { PhoneVerificationModule } from '../phone-verification/phone-verification.module.js';
import { PublicLoyaltyController } from './controllers/public-loyalty.controller.js';
import { PublicLoyaltyService } from './services/public-loyalty.service.js';

/**
 * What guests see of loyalty: the certificate check of the booking form, the certificate
 * page by link, the certificates of a confirmed phone. Apart from LoyaltyModule because the
 * booking page of a location comes from BookingChannelsModule, which depends on bookings,
 * and bookings depend on LoyaltyModule.
 */
@Module({
  imports: [
    LoyaltyModule,
    BonusProgramModule,
    BookingChannelsModule,
    BrandModule,
    ClientsModule,
    LocationModule,
    PhoneVerificationModule,
  ],
  controllers: [PublicLoyaltyController],
  providers: [PublicLoyaltyService],
})
export class LoyaltyPublicModule {}
