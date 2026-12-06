import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { JobQueueModule } from '../job-queue.module.js';
import { JobOutboxService } from './job-outbox.service.js';

/** The one outbox cron: it finds `@JobOutbox` providers of any module. Import once, in the app module. */
@Module({
  imports: [DiscoveryModule, JobQueueModule],
  providers: [JobOutboxService],
})
export class JobOutboxModule {}
