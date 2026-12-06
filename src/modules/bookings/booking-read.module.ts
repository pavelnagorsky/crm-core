import { Module } from '@nestjs/common';
import { BookingAbonementReadService } from './services/read/booking-abonement-read.service.js';
import { BookingPricingReadService } from './services/read/booking-pricing-read.service.js';
import { BookingStaffNoticeReadService } from './services/read/booking-staff-notice-read.service.js';

/**
 * Read models of bookings for other modules (notifications, abonements, pricing). Depends on the
 * database only, so those modules import it without a cycle with `BookingsModule`, which imports
 * them. The write side and the facades stay in `BookingsModule`.
 */
@Module({
  providers: [
    BookingAbonementReadService,
    BookingPricingReadService,
    BookingStaffNoticeReadService,
  ],
  exports: [
    BookingAbonementReadService,
    BookingPricingReadService,
    BookingStaffNoticeReadService,
  ],
})
export class BookingReadModule {}
