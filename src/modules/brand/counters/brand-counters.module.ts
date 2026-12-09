import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../../database/database.module.js';
import { BrandCounterService } from './brand-counter.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [BrandCounterService],
  exports: [BrandCounterService],
})
export class BrandCountersModule {}
