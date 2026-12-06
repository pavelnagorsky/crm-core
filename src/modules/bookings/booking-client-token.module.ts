import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { BookingClientTokenService } from './services/booking-client-token.service.js';

/** Signs the client's booking management link: bookings checks it, notifications put it in letters. */
@Module({
  imports: [JwtModule.register({})],
  providers: [BookingClientTokenService],
  exports: [BookingClientTokenService],
})
export class BookingClientTokenModule {}
