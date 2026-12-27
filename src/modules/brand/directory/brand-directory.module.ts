import { Module } from '@nestjs/common';
import { BrandDirectoryService } from './services/brand-directory.service.js';

/** Apart from `BrandModule`, which pulls in billing and access: billing reads the directory too. */
@Module({
  providers: [BrandDirectoryService],
  exports: [BrandDirectoryService],
})
export class BrandDirectoryModule {}
