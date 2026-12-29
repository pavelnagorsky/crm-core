import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { IDatabasePoolStats } from './interfaces/database-pool-stats.interface.js';
import { ITransactions } from './interfaces/transactions.interface.js';

/** A subclass cannot narrow or widen the options of `$transaction`, so its type is replaced here. */
const Client = PrismaClient as unknown as new (
  options: ConstructorParameters<typeof PrismaClient>[0],
) => Omit<PrismaClient, '$transaction'> & ITransactions;

/** Injected through `ambientClient` (`DatabaseModule`): inside `$transaction` every query joins it. */
@Injectable()
export class DatabaseService
  extends Client
  implements OnModuleInit, OnApplicationShutdown
{
  /** Created here rather than by the adapter only to read its stats; the adapter still owns and closes it. */
  private readonly pool: Pool;

  constructor(config: ConfigService) {
    const pool = new Pool({
      connectionString: config.get<string>('database.url'),
      max: config.get<number>('database.poolSize'),
    });
    super({
      adapter: new PrismaPg(pool, { disposeExternalPool: true }),
      transactionOptions: {
        timeout: 10_000,
      },
    });
    this.pool = pool;
  }

  get poolStats(): IDatabasePoolStats {
    return {
      total: this.pool.totalCount,
      idle: this.pool.idleCount,
      waiting: this.pool.waitingCount,
    };
  }

  async onModuleInit() {
    await this.$connect();
  }

  /**
   * The last step of the shutdown rather than `onModuleDestroy`: the event relay, crons and the jobs
   * pg-boss lets finish (`JobQueueService.onApplicationShutdown`) still write until then. Global
   * modules are destroyed in no fixed order, so `onModuleDestroy` would run before the relay's.
   */
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
