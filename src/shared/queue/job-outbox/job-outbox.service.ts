import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { ExclusiveCron } from '../../cron/decorators/exclusive-cron.decorator.js';
import { JobQueueService } from '../job-queue.service.js';
import { JOB_OUTBOX_KIND } from './constants/job-outbox.constants.js';
import { JobOutboxKind } from './interfaces/job-outbox-kind.interface.js';

/**
 * Hands over the rows of every `@JobOutbox` kind that have no job yet, once a minute, and purges
 * old rows daily. A failing row is logged and does not stop the rest.
 */
@Injectable()
export class JobOutboxService implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobOutboxService.name);
  private readonly reflector = new Reflector();
  private kinds: JobOutboxKind[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly jobQueue: JobQueueService,
  ) {}

  onApplicationBootstrap(): void {
    this.kinds = this.discovery
      .getProviders()
      .map((wrapper) => wrapper.instance as object | undefined)
      .filter(
        (instance): instance is JobOutboxKind =>
          !!instance &&
          typeof instance.constructor === 'function' &&
          !!this.reflector.get<boolean | undefined>(
            JOB_OUTBOX_KIND,
            instance.constructor,
          ),
      );
  }

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async handOverOrphans(): Promise<void> {
    for (const kind of this.kinds) {
      if (kind.needsQueue && !this.jobQueue.ready) continue;
      await this.handOverKind(kind).catch((error: unknown) =>
        this.logger.error(
          `Failed to look for waiting ${kind.name}`,
          error instanceof Error ? error.stack : String(error),
        ),
      );
    }
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(): Promise<void> {
    for (const kind of this.kinds) {
      try {
        const count = await kind.purge();
        if (count) this.logger.log(`old ${kind.name} removed: count=${count}`);
      } catch (error) {
        this.logger.error(
          `Failed to remove old ${kind.name}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async handOverKind(kind: JobOutboxKind): Promise<void> {
    const orphans = await kind.findOrphans(
      new Date(Date.now() - kind.orphanAfterMs),
      kind.batchSize,
    );
    let handedOver = 0;
    for (const row of orphans) {
      try {
        if (await kind.handOver(row)) handedOver++;
      } catch (error) {
        this.logger.error(
          `Failed to hand over a waiting ${kind.name}: id=${row.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (handedOver)
      this.logger.log(`waiting ${kind.name} handed over: count=${handedOver}`);
  }
}
