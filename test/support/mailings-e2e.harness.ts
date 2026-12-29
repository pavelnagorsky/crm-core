import { Logger, Type } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { DatabaseService } from '../../src/database/database.service.js';
import { testDb } from '../../src/shared/database/transactions/testing/test-database.js';
import { SmsQueueService } from '../../src/modules/client-notifications/services/sms-queue.service.js';
import { SmsConnectionFacade } from '../../src/modules/sms-connection/sms-connection.facade.js';

/**
 * The real mailings services on the local copy of stage (docs/mailings-api.md): the whole app is
 * compiled with APP_ROLE=api and never initialised, so no cron, queue worker or Redis starts.
 * Every service reads and writes through one swappable database: a test transaction that is
 * rolled back, or the real client for the specs that need committed rows. Two boundaries are
 * replaced: the SMS queue records its jobs instead of writing pg-boss rows (nothing can be
 * delivered), and the SMS connection is read from its row without decrypting the credentials.
 */
type Db = PrismaClient | Prisma.TransactionClient;

/** Thrown to roll the test transaction back. */
const ROLLBACK = new Error('rollback');

export interface QueuedSmsJob {
  messageId: string;
  sendAt: Date;
}

export interface MailingsHarness {
  db: PrismaClient;
  moduleRef: TestingModule;
  /** Jobs the SMS queue was asked to create, in order. */
  jobs: QueuedSmsJob[];
  get<T>(type: Type<T>): T;
  /** Runs with every service inside one transaction that is rolled back afterwards. */
  inRolledBackTransaction(run: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void>;
  /** Services use the real client: their transactions commit. */
  useCommitted(): void;
  close(): Promise<void>;
}

export async function bootMailings(url: string): Promise<MailingsHarness> {
  // No crons and queue workers (they only run in background roles), no Redis: memory stores.
  process.env.APP_ROLE = 'api';
  process.env.REDIS_URL = '';
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  let current: Db | null = null;
  let inTx = false;
  const database = new Proxy(
    {},
    {
      get(_target, key) {
        if (!current) return Reflect.get(_target, key);
        if (key === '$transaction' && inTx)
          return (arg: unknown) =>
            typeof arg === 'function'
              ? (arg as (tx: Db) => unknown)(current!)
              : Promise.all(arg as Promise<unknown>[]);
        const value = (current as unknown as Record<PropertyKey, unknown>)[key];
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(current) : value;
      },
    },
  );
  const jobs: QueuedSmsJob[] = [];
  const queue = {
    send: async (list: QueuedSmsJob[]) => {
      jobs.push(...list);
    },
  };
  const connections = {
    active: async (locationId: string) => {
      const row = await current!.smsConnection.findUnique({ where: { locationId } });
      return row
        ? { gateway: null, provider: row.provider, sender: row.sender, status: row.status }
        : null;
    },
  };

  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService)
    .useValue(testDb(database))
    .overrideProvider(SmsQueueService)
    .useValue(queue)
    .overrideProvider(SmsConnectionFacade)
    .useValue(connections)
    .compile();

  return {
    db,
    moduleRef,
    jobs,
    get: (type) => moduleRef.get(type, { strict: false }),
    async inRolledBackTransaction(run) {
      jobs.length = 0;
      await db
        .$transaction(
          async (tx) => {
            current = tx;
            inTx = true;
            try {
              await run(tx);
            } finally {
              current = null;
              inTx = false;
            }
            throw ROLLBACK;
          },
          { timeout: 120_000, maxWait: 20_000 },
        )
        .catch((error: unknown) => {
          if (error !== ROLLBACK) throw error;
        });
    },
    useCommitted() {
      jobs.length = 0;
      current = db;
      inTx = false;
    },
    async close() {
      current = null;
      await db.$disconnect();
    },
  };
}
