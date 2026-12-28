import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiscoveryService } from '@nestjs/core';
import { JobWithMetadata } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  deadLetterQueueOf,
  DOMAIN_EVENT_DEAD_LETTER_OPTIONS,
  DOMAIN_EVENT_QUEUE_OPTIONS,
  DOMAIN_EVENT_WORKER_CONCURRENCY,
  DOMAIN_EVENT_WORKER_POLLING_SECONDS,
} from '../constants/domain-events.constants.js';
import {
  domainEventRoutesOf,
  routeDomainEvent,
} from '../domain-event-routes.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';
import { DomainEventRoutes } from '../interfaces/domain-event-routes.interface.js';
import { DomainEventDeadLetters } from './domain-event-dead-letters.service.js';
import { DomainEventMetrics } from './domain-event-metrics.service.js';

/**
 * Finds `@DomainEventSubscriber` providers at start, subscribes their queue to the types of their
 * `@OnDomainEvent` methods and, where background work runs, works the queue: each job is one event,
 * routed to the methods of its type. A failed handler fails the job, pg-boss retries it; after the
 * last attempt the job goes to the queue's dead-letter queue (`<queue>.dead-letter`).
 */
@Injectable()
export class DomainEventSubscribers
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DomainEventSubscribers.name);
  private readonly worker: boolean;
  /** The dead-letter replay on start: shutdown waits for it while pg-boss and the database are up. */
  private startReplay: Promise<void> | null = null;

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly jobQueue: JobQueueService,
    config: ConfigService,
    private readonly metrics: DomainEventMetrics,
    private readonly deadLetters: DomainEventDeadLetters,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    const subscribers = this.collect();
    await this.jobQueue.onReady(async (boss) => {
      for (const subscriber of subscribers) {
        const deadLetter = deadLetterQueueOf(subscriber.queue);
        // createQueue leaves an existing queue as it was; updateQueue applies changed options.
        await boss.createQueue(deadLetter, DOMAIN_EVENT_DEAD_LETTER_OPTIONS);
        await boss.updateQueue(deadLetter, DOMAIN_EVENT_DEAD_LETTER_OPTIONS);
        const options = { ...DOMAIN_EVENT_QUEUE_OPTIONS, deadLetter };
        await boss.createQueue(subscriber.queue, options);
        await boss.updateQueue(subscriber.queue, options);
        for (const type of subscriber.handlers.keys())
          await boss.subscribe(type, subscriber.queue);
        if (!this.worker) continue;
        this.metrics.watchDeadLetter(subscriber.queue, deadLetter);
        this.deadLetters.watch(subscriber.queue);
        await boss.work(
          subscriber.queue,
          {
            localConcurrency: DOMAIN_EVENT_WORKER_CONCURRENCY,
            pollingIntervalSeconds: DOMAIN_EVENT_WORKER_POLLING_SECONDS,
            includeMetadata: true,
          },
          async ([job]: JobWithMetadata<DomainEventMessage>[]) =>
            this.work(subscriber, job),
        );
      }
      if (subscribers.length)
        this.logger.log(
          `Domain event subscribers: ${subscribers.map((s) => `${s.queue} [${[...s.handlers.keys()].join(', ')}]`).join('; ')}`,
        );
      // A deploy usually brings the fix of what was given up: hand it over again right away.
      if (this.worker)
        this.startReplay = this.deadLetters.replayAll().then(
          () => undefined,
          (error: unknown) =>
            this.logger.warn(
              `Dead-letter replay on start failed: ${errorText(error)}`,
            ),
        );
    });
  }

  /**
   * Workers are not stopped here: `JobQueueService.onApplicationShutdown` stops them all with one
   * deadline and the database disconnects after it.
   */
  async onModuleDestroy(): Promise<void> {
    await this.startReplay;
  }

  /**
   * One job: the event routed to its handlers. A failure is thrown again for pg-boss to retry;
   * on the last attempt the event is given up (pg-boss copies it to the dead-letter queue), which
   * is logged and counted for the alert.
   */
  async work(
    subscriber: DomainEventRoutes,
    job: Pick<
      JobWithMetadata<DomainEventMessage>,
      'data' | 'retryCount' | 'retryLimit'
    >,
  ): Promise<void> {
    try {
      await this.dispatch(subscriber, job.data);
    } catch (error) {
      // pg-boss retries while retryCount < retryLimit; at the limit the job fails for good.
      if (job.retryCount >= job.retryLimit) {
        const { id, type, locationId } = job.data;
        this.logger.error(
          `domain event lost: queue=${subscriber.queue} type=${type} eventId=${id} locationId=${locationId ?? '-'} error=${errorText(error)}`,
        );
        this.metrics.eventLost(subscriber.queue, type);
      }
      throw error;
    }
  }

  /**
   * Routes the event to its handlers. An event of another version than the handlers are written for
   * goes straight to the dead-letter queue, where it waits for a person (a fixed subscriber and
   * `yarn events:replay`); the job itself succeeds.
   */
  async dispatch(
    subscriber: DomainEventRoutes,
    message: DomainEventMessage,
  ): Promise<void> {
    const result = await routeDomainEvent(subscriber, message);
    if (result.outcome !== 'version-mismatch') return;
    const deadLetter = deadLetterQueueOf(subscriber.queue);
    await this.jobQueue.boss.send(deadLetter, message);
    this.logger.error(
      `domain event version mismatch: queue=${subscriber.queue} type=${message.type} eventId=${message.id} locationId=${message.locationId ?? '-'} got=${message.version} expected=${result.expected}, sent to ${deadLetter}`,
    );
    this.metrics.eventLost(subscriber.queue, message.type);
  }

  /** Queues that have a subscriber in this version of the code. */
  queues(): string[] {
    return this.collect().map(({ queue }) => queue);
  }

  private collect(): DomainEventRoutes[] {
    const subscribers: DomainEventRoutes[] = [];
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as object | undefined;
      if (!instance || !wrapper.metatype) continue;
      const routes = domainEventRoutesOf(instance);
      if (routes) subscribers.push(routes);
    }
    return subscribers;
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
