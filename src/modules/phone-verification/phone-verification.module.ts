import { NotificationsModule } from '../notifications/notifications.module.js';
import { Module } from '@nestjs/common';
import { SmsModule } from '../../shared/sms/sms.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BookingPageLinksModule } from '../booking-channels/booking-page-links.module.js';
import { LocationModule } from '../location/location.module.js';
import { PublicPhoneVerificationController } from './controllers/public-phone-verification.controller.js';
import { PhoneVerificationCron } from './jobs/phone-verification.cron.js';
import { PhoneCodeReservationService } from './services/phone-code-reservation.service.js';
import { PhoneCodeService } from './services/phone-code.service.js';
import { PhoneSmsAlertService } from './services/phone-sms-alert.service.js';
import { PhoneTokenService } from './services/phone-token.service.js';
import { PhoneVerificationService } from './services/phone-verification.service.js';
import { VerifiedPhoneService } from './services/verified-phone.service.js';

@Module({
  imports: [
    SmsModule,
    LocationModule,
    BillingCoreModule,
    BookingPageLinksModule,
    NotificationsModule,
  ],
  controllers: [PublicPhoneVerificationController],
  providers: [
    PhoneCodeService,
    PhoneCodeReservationService,
    VerifiedPhoneService,
    PhoneSmsAlertService,
    PhoneTokenService,
    PhoneVerificationService,
    PhoneVerificationCron,
  ],
  exports: [PhoneVerificationService, VerifiedPhoneService, PhoneTokenService],
})
export class PhoneVerificationModule {}
