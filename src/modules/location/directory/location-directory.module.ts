import { Module } from '@nestjs/common';
import { LocationDirectoryService } from './services/location-directory.service.js';

@Module({
  providers: [LocationDirectoryService],
  exports: [LocationDirectoryService],
})
export class LocationDirectoryModule {}
