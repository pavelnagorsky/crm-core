import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DomainEvent, Prisma } from '@prisma/client';
import { fromPrisma } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  DOMAIN_EVENT_RELAY_BATCH,
  DOMAIN_EVENT_RELAY_INTERVAL_MS,
} from '../constants/domain-events.constants.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';

/**
 * Hands committed events to the subscriber queues (pg-boss publish fans out by subscription). The
 * publish and the mark go in one transaction, so an event reaches the queues exactly once; rows are
 * taken with SKIP LOCKED, so several workers share the work. Runs only where background work runs.
 */
@Injectable()
export class DomainEventRelay
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DomainEventRelay.name);
  private readonly worker: boolean;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly jobQueue: JobQueueService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  onApplicationBootstrap(): void {
    if (!this.worker) return;
    this.timer = setInterval(
      () => void this.tick(),
      DOMAIN_EVENT_RELAY_INTERVAL_MS,
    );
    this.logger.log('Domain event relay started');
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Moves everything waiting; does nothing while the queue is down or the last run is still going. */
  async tick(): Promise<void> {
    if (this.running || !this.jobQueue.ready) return;
    this.running = true;
    try {
      while ((await this.dispatchBatch()) === DOMAIN_EVENT_RELAY_BATCH);
    } catch (error) {
      this.logger.error(
        'Failed to hand domain events to the queues',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.running = false;
    }
  }

  async dispatchBatch(): Promise<number> {
    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<DomainEvent[]>(Prisma.sql`
          SELECT * FROM "DomainEvent"
          WHERE "dispatchedAt" IS NULL
          ORDER BY "occurredAt", "id"
          LIMIT ${DOMAIN_EVENT_RELAY_BATCH}
          FOR UPDATE SKIP LOCKED
        `);
        if (!rows.length) return 0;
        const db = fromPrisma(tx);
        for (const row of rows)
          await this.jobQueue.boss.publish(row.type, toMessage(row), { db });
        await tx.domainEvent.updateMany({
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
        ? { type: row.subjectType, id: row.subjectId }
        : null,
    data: row.data,
  };
}
