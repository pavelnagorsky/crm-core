import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ambientClient } from '../shared/database/transactions/ambient-client.js';
import { DatabaseMetrics } from './database.metrics.js';
import { DatabaseService } from './database.service.js';

@Global()
@Module({
  providers: [
    {
      provide: DatabaseService,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        ambientClient(new DatabaseService(config)),
    },
    DatabaseMetrics,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}
