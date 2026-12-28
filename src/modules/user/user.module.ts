import { Module } from '@nestjs/common';
import { BookingTrafficModule } from '../booking-traffic/booking-traffic.module.js';
import { SignUpSourceService } from './services/sign-up-source.service.js';
import { UserService } from './services/user.service.js';

@Module({
  imports: [BookingTrafficModule],
  providers: [UserService, SignUpSourceService],
  exports: [UserService, SignUpSourceService],
})
export class UserModule {}
