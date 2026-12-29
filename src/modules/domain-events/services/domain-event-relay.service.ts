import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DomainEvent, Prisma } from '@prisma/client';
import { Client } from 'pg';
import { fromPrisma, SendOptions } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  DOMAIN_EVENT_LISTEN_RETRY_MAX_MS,
  DOMAIN_EVENT_LISTEN_RETRY_MS,
  DOMAIN_EVENT_NOTIFY_DEBOUNCE_MS,
  DOMAIN_EVENT_RELAY_BATCH,
  DOMAIN_EVENT_RELAY_POLL_MS,
  HISTORY_EVENT_PRIORITY,
} from '../constants/domain-events.constants.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';
import { DomainEventListener } from './domain-event-listener.js';

/**
 * Hands committed events to the subscriber queues (pg-boss publish fans out by subscription). The
 * publish and the mark go in one transaction, so an event reaches the queues exactly once; rows are
 * taken with SKIP LOCKED, so several workers share the work. Runs only where background work runs.
 *
 * Woken by the `domain_event_notify` trigger through `DomainEventListener` (LISTEN on its own
 * connection), with a poll every `DOMAIN_EVENT_RELAY_POLL_MS` as the backstop.
 */
@Injectable()
export class DomainEventRelay
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DomainEventRelay.name);
  private readonly worker: boolean;
  private readonly databaseUrl: string | undefined;
  private listener: DomainEventListener | null = null;
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly jobQueue: JobQueueService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
    this.databaseUrl = config.get<string>('database.url');
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.worker) return;
    this.start();
    // Events written while the queue was down go as soon as it is up.
    await this.jobQueue.onReady(() => this.tick());
  }

  /** LISTEN plus the backstop poll; `pollMs` is shorter only in tests. */
  start(pollMs = DOMAIN_EVENT_RELAY_POLL_MS): void {
    this.listener = new DomainEventListener({
      createClient: () => this.createListenClient(),
      onWake: () => void this.tick(),
      debounceMs: DOMAIN_EVENT_NOTIFY_DEBOUNCE_MS,
      retryMs: DOMAIN_EVENT_LISTEN_RETRY_MS,
      retryMaxMs: DOMAIN_EVENT_LISTEN_RETRY_MAX_MS,
      logger: this.logger,
    });
    this.listener.start();
    this.timer = setInterval(() => void this.tick(), pollMs);
    this.logger.log('Domain event relay started');
  }

  /** Closes the LISTEN connection and lets the run in progress finish. */
  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.listener?.stop();
    this.listener = null;
    await this.current;
  }

  /** True while the LISTEN connection is up. */
  get listening(): boolean {
    return this.listener?.listening ?? false;
  }

  /**
   * Moves everything waiting; does nothing while the queue is down. A wake-up during a run is not
   * lost: the run goes once more, as the NOTIFY may be for a row it no longer sees.
   */
  tick(): Promise<void> {
    if (this.current) {
      this.again = true;
      return this.current;
    }
    if (!this.jobQueue.ready) return Promise.resolve();
    this.current = this.drain().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  async dispatchBatch(): Promise<number> {
    return this.db.$transaction(
      async () => {
        const rows = await this.db.$queryRaw<DomainEvent[]>(Prisma.sql`
          SELECT * FROM "DomainEvent"
          WHERE "dispatchedAt" IS NULL
          ORDER BY "history", "occurredAt", "id"
          LIMIT ${DOMAIN_EVENT_RELAY_BATCH}
          FOR UPDATE SKIP LOCKED
        `);
        if (!rows.length) return 0;
        const db = fromPrisma(this.db);
        for (const row of rows)
          await this.jobQueue.boss.publish(
            row.type,
            toMessage(row),
            jobOptions(row, db),
          );
        await this.db.domainEvent.updateMany({
          where: { id: { in: rows.map((row) => row.id) } },
          data: { dispatchedAt: new Date() },
        });
        this.logger.log(
          `domain events handed over: ${rows.map((row) => `${row.type}:${row.id}`).join(', ')}`,
        );
        return rows.length;
      },
      { timeout: 30_000 },
    );
  }

  /** A separate connection: LISTEN holds it for the life of the process. */
  protected createListenClient(): Client {
    return new Client({
      connectionString: this.databaseUrl,
      application_name: 'klendo-core-events',
      keepAlive: true,
    });
  }

  private async drain(): Promise<void> {
    do {
      this.again = false;
      try {
        while ((await this.dispatchBatch()) === DOMAIN_EVENT_RELAY_BATCH);
      } catch (error) {
        this.logger.error(
          'Failed to hand domain events to the queues',
          error instanceof Error ? error.stack : String(error),
        );
        return;
      }
    } while (this.again && this.jobQueue.ready);
  }
}

/**
 * A delayed event becomes a job that may not start before `deliverAt`. Events of a history import wait
 * behind the live ones: filling one salon must not hold up the others.
 */
function jobOptions(row: DomainEvent, db: SendOptions['db']): SendOptions {
  return {
    db,
    ...(row.deliverAt && { startAfter: row.deliverAt }),
    ...(row.history && { priority: HISTORY_EVENT_PRIORITY }),
  };
}

export function toMessage(row: DomainEvent): DomainEventMessage {
  return {
    id: row.id,
    type: row.type,
    version: row.version,
    occurredAt: row.occurredAt.toISOString(),
    brandId: row.brandId,
    locationId: row.locationId,
    actor: {
      ...(row.actorId ? { id: row.actorId } : {}),
      name: row.actorName,
      role: row.actorRole as DomainEventMessage['actor']['role'],
    },
    subject:
      row.subjectType && row.subjectId
        ? {
            type: row.subjectType,
            id: row.subjectId,
            ...(row.subjectVersion === null
              ? {}
              : { version: row.subjectVersion }),
          }
        : null,
    ...(row.history && { history: true as const }),
    data: row.data,
  };
}
