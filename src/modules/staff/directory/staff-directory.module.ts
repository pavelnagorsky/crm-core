import { Module } from '@nestjs/common';
import { StaffDirectoryService } from './services/staff-directory.service.js';

@Module({
  providers: [StaffDirectoryService],
  exports: [StaffDirectoryService],
})
export class StaffDirectoryModule {}
