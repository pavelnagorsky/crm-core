import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Job } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  DOMAIN_EVENT_QUEUE_OPTIONS,
  DOMAIN_EVENT_SUBSCRIBER,
  DOMAIN_EVENT_WORKER_CONCURRENCY,
  ON_DOMAIN_EVENT,
} from '../constants/domain-events.constants.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';

type Handler = (message: DomainEventMessage) => Promise<unknown>;

interface Subscriber {
  queue: string;
  handlers: Map<string, Handler[]>;
}

/**
 * Finds `@DomainEventSubscriber` providers at start, subscribes their queue to the types of their
 * `@OnDomainEvent` methods and, where background work runs, works the queue: each job is one event,
 * routed to the methods of its type. A failed handler fails the job, pg-boss retries it.
 */
@Injectable()
export class DomainEventSubscribers
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DomainEventSubscribers.name);
  private readonly worker: boolean;
  private readonly working: string[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly jobQueue: JobQueueService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    const subscribers = this.collect();
    await this.jobQueue.onReady(async (boss) => {
      for (const subscriber of subscribers) {
        await boss.createQueue(subscriber.queue, DOMAIN_EVENT_QUEUE_OPTIONS);
        // createQueue leaves an existing queue as it was; this applies changed options.
        await boss.updateQueue(subscriber.queue, DOMAIN_EVENT_QUEUE_OPTIONS);
        for (const type of subscriber.handlers.keys())
          await boss.subscribe(type, subscriber.queue);
        if (!this.worker) continue;
        await boss.work(
          subscriber.queue,
          { localConcurrency: DOMAIN_EVENT_WORKER_CONCURRENCY },
          async ([job]: Job<DomainEventMessage>[]) =>
            this.dispatch(subscriber, job.data),
        );
        this.working.push(subscriber.queue);
      }
      if (subscribers.length)
        this.logger.log(
          `Domain event subscribers: ${subscribers.map((s) => `${s.queue} [${[...s.handlers.keys()].join(', ')}]`).join('; ')}`,
        );
    });
  }

  async onModuleDestroy(): Promise<void> {
    for (const queue of this.working.splice(0))
      await this.jobQueue.boss.offWork(queue, { wait: true });
  }

  async dispatch(
    subscriber: Subscriber,
    message: DomainEventMessage,
  ): Promise<void> {
    const handlers = subscriber.handlers.get(message.type);
    // A handler removed in a newer version: its old subscription may still deliver.
    if (!handlers) return;
    for (const handler of handlers) await handler(message);
  }

  private collect(): Subscriber[] {
    const subscribers: Subscriber[] = [];
    for (const wrapper of this.discovery.getProviders()) {
      const instance = wrapper.instance as Record<string, unknown> | undefined;
      if (!instance || !wrapper.metatype) continue;
      const queue = this.reflector.get<string | undefined>(
        DOMAIN_EVENT_SUBSCRIBER,
        wrapper.metatype,
      );
      if (!queue) continue;
      const handlers = new Map<string, Handler[]>();
      const prototype = Object.getPrototypeOf(instance) as object;
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const method = instance[name] as (...args: unknown[]) => unknown;
        const types = this.reflector.get<
          DomainEventType<unknown>[] | undefined
        >(ON_DOMAIN_EVENT, method);
        if (!types) continue;
        const handler: Handler = async (message) =>
          method.call(instance, message);
        for (const { type } of types)
          handlers.set(type, [...(handlers.get(type) ?? []), handler]);
      }
      if (handlers.size) subscribers.push({ queue, handlers });
    }
    return subscribers;
  }
}
