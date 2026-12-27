import { Module } from '@nestjs/common';
import { AccessDirectoryService } from './services/access-directory.service.js';

@Module({
  providers: [AccessDirectoryService],
  exports: [AccessDirectoryService],
})
export class AccessDirectoryModule {}
