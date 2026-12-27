import { Module } from '@nestjs/common';
import { BrandDirectoryModule } from '../brand/directory/brand-directory.module.js';
import { PlatformSmsController } from './controllers/platform-sms.controller.js';
import { PlatformSmsService } from './services/platform-sms.service.js';

/** The journal of SMS of the admin panel. Owns no tables: each owner gives the SQL of its own one. */
@Module({
  imports: [BrandDirectoryModule],
  controllers: [PlatformSmsController],
  providers: [PlatformSmsService],
})
export class PlatformSmsModule {}
