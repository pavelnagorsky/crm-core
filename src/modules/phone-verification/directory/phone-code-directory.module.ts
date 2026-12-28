import { Module } from '@nestjs/common';
import { PhoneCodeDirectoryService } from './services/phone-code-directory.service.js';

@Module({
  providers: [PhoneCodeDirectoryService],
  exports: [PhoneCodeDirectoryService],
})
export class PhoneCodeDirectoryModule {}
