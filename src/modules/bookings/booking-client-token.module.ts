import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { BookingClientTokenService } from './services/booking-client-token.service.js';
import { WaitlistTokenService } from './services/waitlist-token.service.js';

/**
 * Signs the client's booking management link: bookings checks it, notifications put it in letters.
 * Also the waitlist link of a guest.
 */
@Module({
  imports: [JwtModule.register({})],
  providers: [BookingClientTokenService, WaitlistTokenService],
  exports: [BookingClientTokenService, WaitlistTokenService],
})
export class BookingClientTokenModule {}
