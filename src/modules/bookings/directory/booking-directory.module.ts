import { Module } from '@nestjs/common';
import { BookingDirectoryService } from './services/booking-directory.service.js';

@Module({
  providers: [BookingDirectoryService],
  exports: [BookingDirectoryService],
})
export class BookingDirectoryModule {}
