import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { deadLetterQueueOf } from '../src/modules/domain-events/constants/domain-events.constants.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../src/modules/domain-events/decorators/on-domain-event.decorator.js';
import { defineDomainEvent } from '../src/modules/domain-events/define-domain-event.js';
import { domainEventRoutesOf } from '../src/modules/domain-events/domain-event-routes.js';
import type { DomainEventMessage } from '../src/modules/domain-events/interfaces/domain-event-message.interface.js';
import { replayDomainEvent } from '../src/modules/domain-events/replay-domain-event.js';
import { DomainEventDeadLetters } from '../src/modules/domain-events/services/domain-event-dead-letters.service.js';
import { DomainEventMetrics } from '../src/modules/domain-events/services/domain-event-metrics.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import {
  DomainEventRelay,
  toMessage,
} from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { DomainEventSubscribers } from '../src/modules/domain-events/services/domain-event-subscribers.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { AppRole } from '../src/shared/enums/app-role.enum.js';
import { MetricsService } from '../src/shared/metrics/metrics.service.js';
import { metricValue } from '../src/shared/metrics/testing/metric-value.js';
import { JobQueueService } from '../src/shared/queue/job-queue.service.js';

/**
 * The domain event bus against a real PostgreSQL and pg-boss (docs/refactoring-plan.md, D7, Ф1a):
 * NOTIFY wakes the relay, the poll backs it up, `deliverAt`, dead-letter, replay and the test bus.
 * Needs a migrated database in TEST_DATABASE_URL. Event types and queues are unique to the run and
 * removed afterwards; nothing else in the database is changed.
 */
const url = process.env.TEST_DATABASE_URL;
const run = randomUUID().slice(0, 8);
const actor = { name: 'Система', role: AuditActorRole.SYSTEM };

/** Thrown to roll the test transaction back. */
const ROLLBACK = new Error('rollback');

async function until<T>(
  read: () => Promise<T | null | undefined | false>,
  timeoutMs: number,
  stepMs = 5,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`not within ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
}

/** A relay whose LISTEN connection never comes up: only the poll is left. */
class DeafRelay extends DomainEventRelay {
  protected override createListenClient(): Client {
    return new Client({ connectionString: 'postgresql://x:x@127.0.0.1:1/x' });
  }
}

describe.skipIf(!url)('Domain event bus on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const config = new ConfigService({
    app: { role: AppRole.WORKER },
    database: { url },
  });
  const jobQueue = new JobQueueService(config);
  const publisher = new DomainEventPublisher({} as never, testDb(db));
  const type = `e2e.bus-${run}`;
  const Happened = defineDomainEvent<{ step: string }>(type);
  const queue = `e2e-bus-${run}.events`;
  const queues: string[] = [];
  const relays: DomainEventRelay[] = [];

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await jobQueue.onModuleInit();
    expect(jobQueue.ready).toBe(true);
    await jobQueue.boss.createQueue(queue);
    await jobQueue.boss.subscribe(type, queue);
    queues.push(queue);
  });

  afterEach(async () => {
    for (const relay of relays.splice(0)) await relay.onModuleDestroy();
  });

  afterAll(async () => {
    for (const name of queues) {
      await jobQueue.boss.offWork(name, { wait: false }).catch(() => {});
      await jobQueue.boss.unsubscribe(type, name).catch(() => {});
      await jobQueue.boss.deleteQueue(name).catch(() => {});
    }
    await db.domainEvent.deleteMany({
      where: { type: { startsWith: `e2e.bus-${run}` } },
    });
    await jobQueue.onApplicationShutdown();
    await db.$disconnect();
    vi.restoreAllMocks();
  });

  function startRelay(pollMs: number, deaf = false): DomainEventRelay {
    const relay = new (deaf ? DeafRelay : DomainEventRelay)(
      testDb(db),
      jobQueue,
      config,
    );
    relay.start(pollMs);
    relays.push(relay);
    return relay;
  }

  function publish(step: string, deliverAt?: Date): Promise<string> {
    return inTransaction(db, () =>
      publisher.publish(Happened, {
        actor,
        data: { step },
        deliverAt,
      }),
    );
  }

  function dispatched(id: string): Promise<Date | null> {
    return db.domainEvent
      .findUniqueOrThrow({ where: { id }, select: { dispatchedAt: true } })
      .then((row) => row.dispatchedAt);
  }

  async function fetchJob(
    name: string,
    eventId: string,
  ): Promise<DomainEventMessage | null> {
    const jobs = await jobQueue.boss.fetch<DomainEventMessage>(name, {
      batchSize: 10,
    });
    for (const job of jobs) await jobQueue.boss.complete(name, job.id);
    return jobs.find((job) => job.data.id === eventId)?.data ?? null;
  }

  it('an insert wakes the relay by NOTIFY: handed over in under 200 ms', async () => {
    // The poll is out of the picture: only NOTIFY can move the event.
    const relay = startRelay(60_000);
    await until(async () => relay.listening, 5_000);
    // Warm: the first publish and hand-over of a process open connections and plan queries.
    const warm = await publish('warm');
    await until(() => dispatched(warm), 3_000);

    // Where the time went, for the failure message: wake-up (debounce) and the hand-over itself.
    const marks: string[] = [];
    let t0 = Date.now();
    const tick = relay.tick.bind(relay);
    const batch = relay.dispatchBatch.bind(relay);
    relay.tick = () => (marks.push(`tick ${Date.now() - t0}`), tick());
    relay.dispatchBatch = async () => {
      const s = Date.now() - t0;
      const n = await batch();
      marks.push(`batch ${n} ${s}->${Date.now() - t0}`);
      return n;
    };
    const id = await publish('notify');
    const committed = Date.now();
    t0 = committed;
    await until(() => dispatched(id), 1_000, 2);
    const elapsed = Date.now() - committed;

    expect(elapsed, marks.join(' | ')).toBeLessThan(200);
    expect(await until(() => fetchJob(queue, id), 2_000)).toMatchObject({
      id,
      type,
      data: { step: 'notify' },
    });
  });

  it('without LISTEN the poll still hands the event over', async () => {
    const relay = startRelay(300, true);
    const id = await publish('poll');
    await until(() => dispatched(id), 3_000);
    expect(relay.listening).toBe(false);
    expect(await until(() => fetchJob(queue, id), 2_000)).toMatchObject({
      id,
    });
  });

  it('a delayed event is handed over at once but not delivered before its time', async () => {
    startRelay(60_000);
    const deliverAt = new Date(Date.now() + 2_500);
    const id = await publish('later', deliverAt);
    await until(() => dispatched(id), 3_000);

    expect(await fetchJob(queue, id)).toBeNull();
    const [job] = await jobQueue.boss.findJobs<DomainEventMessage>(queue, {
      data: { id },
    });
    expect(
      Math.abs(job.startAfter.getTime() - deliverAt.getTime()),
    ).toBeLessThan(1_000);

    await new Promise((resolve) =>
      setTimeout(resolve, deliverAt.getTime() - Date.now() + 100),
    );
    expect(await until(() => fetchJob(queue, id), 2_000)).toMatchObject({
      id,
    });
  });

  it('a job that fails every attempt goes to the dead-letter queue', async () => {
    const failingType = `e2e.bus-${run}-failing`;
    const Failing = defineDomainEvent<{ step: string }>(failingType);
    const failingQueue = `e2e-bus-${run}-failing.events`;
    queues.push(failingQueue, deadLetterQueueOf(failingQueue));
    const attempts: string[] = [];

    @DomainEventSubscriber(failingQueue)
    class FailingSubscriber {
      @OnDomainEvent(Failing)
      handle(message: DomainEventMessage): Promise<void> {
        attempts.push(message.id);
        return Promise.reject(new Error('always fails'));
      }
    }

    const metrics = new MetricsService();
    const subscribers = new DomainEventSubscribers(
      {
        getProviders: () => [
          { instance: new FailingSubscriber(), metatype: FailingSubscriber },
        ],
      } as never,
      jobQueue,
      config,
      new DomainEventMetrics(metrics, jobQueue),
      new DomainEventDeadLetters(testDb(db), jobQueue),
    );
    await subscribers.onApplicationBootstrap();
    // Two quick attempts instead of six over minutes; the dead-letter queue stays as set up.
    await jobQueue.boss.updateQueue(failingQueue, {
      retryLimit: 1,
      retryDelay: 0,
      retryBackoff: false,
    });
    try {
      startRelay(60_000);
      const id = await inTransaction(db, () =>
        publisher.publish(Failing, {
          actor,
          data: { step: 'fail' },
        }),
      );

      expect(
        await until(
          () => fetchJob(deadLetterQueueOf(failingQueue), id),
          15_000,
          100,
        ),
      ).toMatchObject({ id, type: failingType });
      expect(attempts).toEqual([id, id]);
      expect(
        await metricValue(metrics.registry, 'klendo_domain_events_lost_total', {
          queue: failingQueue,
          type: failingType,
        }),
      ).toBe(1);
    } finally {
      await subscribers.onModuleDestroy();
      await jobQueue.boss.unsubscribe(failingType, failingQueue);
    }
  });

  it('replays one event to one queue, or to every subscriber of its type', async () => {
    const id = await publish('replay');
    await db.domainEvent.update({
      where: { id },
      data: { dispatchedAt: new Date() },
    });

    await expect(
      replayDomainEvent(db, jobQueue.boss, id, queue),
    ).resolves.toEqual({ eventId: id, type, queue });
    expect(await until(() => fetchJob(queue, id), 2_000)).toMatchObject({
      id,
      data: { step: 'replay' },
    });

    await replayDomainEvent(db, jobQueue.boss, id);
    expect(await until(() => fetchJob(queue, id), 2_000)).toMatchObject({
      id,
    });
  });

  it('the test bus runs subscribers in process until no event waits', async () => {
    const Followed = defineDomainEvent<{ step: string }>(
      `e2e.bus-${run}-followed`,
    );
    await db
      .$transaction(async (tx) => {
        const seen: string[] = [];

        @DomainEventSubscriber(`e2e-bus-${run}-bus.events`)
        class ChainSubscriber {
          @OnDomainEvent(Happened)
          async first(message: DomainEventMessage<{ step: string }>) {
            seen.push(message.data.step);
            await inTransaction(tx, () =>
              publisher.publish(Followed, {
                actor,
                data: { step: `${message.data.step}-followed` },
              }),
            );
          }

          @OnDomainEvent(Followed)
          async second(message: DomainEventMessage<{ step: string }>) {
            seen.push(message.data.step);
          }
        }

        await inTransaction(tx, () =>
          publisher.publish(Happened, { actor, data: { step: 'bus' } }),
        );
        const bus = new DomainEventTestBus(tx, [new ChainSubscriber()]);
        const delivered = await bus.drain();

        expect(seen).toEqual(['bus', 'bus-followed']);
        expect(delivered.map((message) => message.type)).toEqual(
          expect.arrayContaining([type, Followed.type]),
        );
        expect(
          await tx.domainEvent.count({
            where: { dispatchedAt: null },
          } satisfies Prisma.DomainEventCountArgs),
        ).toBe(0);
        throw ROLLBACK;
      })
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  });

  it('an event of another version goes to the dead-letter queue, not to the handler', async () => {
    const versionQueue = `e2e-bus-${run}-version.events`;
    const HappenedV2 = defineDomainEvent<{ step: string }>(type, 2);
    const seen: string[] = [];

    @DomainEventSubscriber(versionQueue)
    class V1Subscriber {
      @OnDomainEvent(Happened)
      handle(message: DomainEventMessage<{ step: string }>): Promise<void> {
        seen.push(message.data.step);
        return Promise.resolve();
      }
    }

    // The test bus: the v2 event is put aside with its dead-letter queue, the v1 one is handled.
    await db
      .$transaction(async (tx) => {
        await inTransaction(tx, () =>
          publisher.publish(Happened, { actor, data: { step: 'v1' } }),
        );
        const v2 = await inTransaction(tx, () =>
          publisher.publish(HappenedV2, {
            actor,
            data: { step: 'v2' },
          }),
        );
        const bus = new DomainEventTestBus(tx, [new V1Subscriber()]);
        await bus.drain();

        expect(seen).toEqual(['v1']);
        expect(bus.deadLetters).toEqual([
          expect.objectContaining({
            queue: deadLetterQueueOf(versionQueue),
            expectedVersion: 1,
            message: expect.objectContaining({ id: v2, version: 2 }),
          }),
        ]);
        throw ROLLBACK;
      })
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });

    // The worker path: the job lands in the real dead-letter queue.
    const deadLetter = deadLetterQueueOf(versionQueue);
    queues.push(deadLetter);
    await jobQueue.boss.createQueue(deadLetter);
    const subscribers = new DomainEventSubscribers(
      { getProviders: () => [] } as never,
      jobQueue,
      config,
      new DomainEventMetrics(new MetricsService(), jobQueue),
      new DomainEventDeadLetters(testDb(db), jobQueue),
    );
    const id = await inTransaction(db, () =>
      publisher.publish(HappenedV2, {
        actor,
        data: { step: 'v2-worker' },
      }),
    );
    const row = await db.domainEvent.findUniqueOrThrow({ where: { id } });
    await subscribers.dispatch(
      domainEventRoutesOf(new V1Subscriber())!,
      toMessage(row),
    );
    expect(seen).toEqual(['v1']);
    expect(await until(() => fetchJob(deadLetter, id), 2_000)).toMatchObject({
      id,
      version: 2,
    });
  });
});
