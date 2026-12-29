import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { fromPrisma, JobInsert, PgBoss } from 'pg-boss';
import { activeTransaction } from '../database/transactions/transaction-context.js';

const POOL_SIZE = 3;
const START_ATTEMPTS = 3;
/** Leaves room within `docker stop --time 30` for the rest of the shutdown. */
const STOP_TIMEOUT_MS = 10_000;
/** Dead-letter jobs read in one page. */
const DEAD_LETTER_PAGE = 100;

type ReadyListener = (boss: PgBoss) => Promise<void>;

/**
 * The pg-boss instance: jobs live in the `pgboss` schema of the application database. Every
 * role puts jobs into it inside its own transactions, so a queue that cannot start fails the
 * start, as the database does.
 */
@Injectable()
export class JobQueueService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(JobQueueService.name);
  readonly boss: PgBoss;
  private isReady = false;
  /** Dead-letter queue by the queue its jobs go back to. */
  private readonly deadLetters = new Map<string, string>();

  constructor(config: ConfigService) {
    this.boss = new PgBoss({
      connectionString: config.get<string>('database.url'),
      application_name: 'klendo-core-jobs',
      max: POOL_SIZE,
      // Recurring work stays on @nestjs/schedule.
      schedule: false,
    });
    // An 'error' event without a listener would crash the process.
    this.boss.on('error', (error) =>
      this.logger.error(`Job queue error: ${error.message}`, error.stack),
    );
    this.boss.on('warning', (warning) =>
      this.logger.warn(`Job queue warning: ${warning.message}`),
    );
  }

  /** False only before the start and after the shutdown. */
  get ready(): boolean {
    return this.isReady;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.boss.start({ attempts: START_ATTEMPTS });
    } catch (error) {
      this.logger.error(
        `Job queue unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
    this.isReady = true;
    this.logger.log('Job queue started');
  }

  /** Puts jobs into a queue. Inside a transaction they exist only if it commits. */
  async insert(
    queue: string,
    jobs: JobInsert[],
    tx: Prisma.TransactionClient | undefined = activeTransaction()?.client,
  ): Promise<void> {
    await this.boss.insert(queue, jobs, tx && { db: fromPrisma(tx) });
  }

  /**
   * Sets up queues and workers from `onApplicationBootstrap`, after the start in `onModuleInit`.
   * A failure fails the start.
   */
  async onReady(listener: ReadyListener): Promise<void> {
    await listener(this.boss);
  }

  /**
   * A job queue whose given-up jobs go back to it on replay (`replayDeadLetters`). Its worker
   * must be idempotent: a replayed job may meet work already done.
   */
  watchDeadLetter(queue: string, deadLetter: string): void {
    this.deadLetters.set(deadLetter, queue);
  }

  /**
   * Puts every job of the watched dead-letter queues back into its queue with the same data and
   * singleton key (pg-boss keeps the key of the source job on the dead letter), on start and every
   * hour with the domain event dead letters. Returns how many went back.
   */
  async replayDeadLetters(): Promise<number> {
    if (!this.isReady) return 0;
    let replayed = 0;
    for (const [deadLetter, queue] of this.deadLetters) {
      // Read first, then move: a page cursor must name a job that still exists.
      const jobs: { id: string; data: object; singletonKey: string | null }[] =
        [];
      try {
        for (;;) {
          const page = await this.boss.findJobs<object>(deadLetter, {
            queued: true,
            limit: DEAD_LETTER_PAGE,
            ...(jobs.length ? { after: jobs[jobs.length - 1].id } : {}),
          });
          jobs.push(...page);
          if (page.length < DEAD_LETTER_PAGE) break;
        }
      } catch (error) {
        // A queue of a new feature may not exist yet on the first start: the others go on.
        this.logger.warn(
          `dead letters not read: queue=${queue} error=${error instanceof Error ? error.message : String(error)}`,
        );
      }
      let sent = 0;
      for (const job of jobs) {
        try {
          if (job.singletonKey)
            await this.boss.send(queue, job.data, {
              singletonKey: job.singletonKey,
            });
          else await this.boss.send(queue, job.data);
        } catch (error) {
          // Stays in the dead-letter queue for the next run.
          this.logger.warn(
            `job replay failed: queue=${queue} jobId=${job.id} error=${error instanceof Error ? error.message : String(error)}`,
          );
          continue;
        }
        await this.boss.deleteJob(deadLetter, job.id);
        sent++;
      }
      if (sent)
        this.logger.log(
          `dead-lettered jobs replayed: queue=${queue} count=${sent}`,
        );
      replayed += sent;
    }
    return replayed;
  }

  /**
   * After the HTTP server closed: requests still running could queue jobs until then. Every worker
   * stops here under one deadline: a job still running after `STOP_TIMEOUT_MS` (an SMTP server that
   * does not answer) is failed and retried later. Never drain workers in `onModuleDestroy`, which
   * has no deadline. The database disconnects after this hook.
   */
  async onApplicationShutdown(): Promise<void> {
    if (!this.isReady) return;
    this.isReady = false;
    await this.boss.stop({ graceful: true, timeout: STOP_TIMEOUT_MS });
  }
}
