import { Module } from '@nestjs/common';
import { UserDirectoryService } from './services/user-directory.service.js';

@Module({
  providers: [UserDirectoryService],
  exports: [UserDirectoryService],
})
export class UserDirectoryModule {}
