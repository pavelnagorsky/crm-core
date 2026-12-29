import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { defineDomainEvent } from './define-domain-event.js';
import { DomainEventPublisher } from './services/domain-event-publisher.service.js';
import {
  DomainEventRelay,
  toMessage,
} from './services/domain-event-relay.service.js';
import { MetricsService } from '../../shared/metrics/metrics.service.js';
import { metricValue } from '../../shared/metrics/testing/metric-value.js';
import { DomainEventsCron } from './jobs/domain-events.cron.js';
import { DomainEventInbox } from './services/domain-event-inbox.service.js';
import { DomainEventMetrics } from './services/domain-event-metrics.service.js';
import { DomainEventSubscribers } from './services/domain-event-subscribers.service.js';
import { DomainEventMessage } from './interfaces/domain-event-message.interface.js';
import { RecordingPublisher } from './testing/recording-publisher.js';
import { withSubjectLock } from './with-subject-lock.js';
import { replayDomainEvent } from './replay-domain-event.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from './decorators/on-domain-event.decorator.js';
import { domainEventRoutesOf } from './domain-event-routes.js';
import { actionNow, isInHistory, runAt } from '../../shared/time/action-clock.js';

const Happened = defineDomainEvent<{ value: number }>('test.happened');
const actor = { id: 'user-1', name: 'Анна', role: AuditActorRole.STAFF };

function publisherWithTx() {
  const tx = {
    domainEvent: { create: vi.fn().mockResolvedValue({ id: 'event-1' }) },
    location: { findUnique: vi.fn().mockResolvedValue({ brandId: 'brand-1' }) },
  };
  const audit = { record: vi.fn().mockResolvedValue({}) };
  const publisher = new DomainEventPublisher(audit as never, testDb());
  return {
    tx,
    audit,
    publisher,
    run: tx as unknown as Prisma.TransactionClient,
  };
}

describe('DomainEventPublisher', () => {
  it('writes the event with the brand of its location', async () => {
    const { tx, audit, publisher, run } = publisherWithTx();
    const id = await inTransaction(run, () =>
      publisher.publish(Happened, {
        locationId: 'loc-1',
        actor,
        subject: { type: 'THING', id: 'thing-1' },
        data: { value: 1 },
      }),
    );
    expect(id).toBe('event-1');
    expect(tx.domainEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'test.happened',
          version: 1,
          brandId: 'brand-1',
          locationId: 'loc-1',
          actorId: 'user-1',
          subjectType: 'THING',
          subjectId: 'thing-1',
          data: { value: 1 },
        }),
      }),
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records the audit entry in the same transaction', async () => {
    const { audit, publisher, run } = publisherWithTx();
    const occurredAt = new Date('2026-12-04T10:00:00Z');
    const entry = {
      entityType: 'BOOKING',
      entityId: 'b-1',
      eventType: 'BOOKING_CREATED',
      actionType: 'CREATE',
      payload: {},
    } as never;
    await inTransaction(run, () =>
      publisher.publish(Happened, {
        brandId: 'brand-2',
        actor,
        data: { value: 2 },
        audit: entry,
        occurredAt,
      }),
    );
    expect(audit.record).toHaveBeenCalledWith({
      ...(entry as object),
      brandId: 'brand-2',
      locationId: null,
      occurredAt,
      actor,
    });
  });

  it('keeps the time a delayed event may be delivered', async () => {
    const { tx, publisher, run } = publisherWithTx();
    const deliverAt = new Date('2026-12-05T09:00:00Z');
    await inTransaction(run, () =>
      publisher.publish(Happened, {
        brandId: 'brand-1',
        actor,
        data: { value: 1 },
        deliverAt,
      }),
    );
    expect(tx.domainEvent.create.mock.calls[0][0].data.deliverAt).toBe(
      deliverAt,
    );
    expect(tx.location.findUnique).not.toHaveBeenCalled();
  });

  it('marks what a history import publishes and dates it by its clock', async () => {
    const { tx, publisher, run } = publisherWithTx();
    const input = { brandId: 'brand-1', actor, data: { value: 1 } };
    const june = new Date('2026-06-10T09:00:00Z');
    await runAt(june, () =>
      inTransaction(run, () => publisher.publish(Happened, input)),
    );
    await inTransaction(run, () => publisher.publish(Happened, input));
    const [past, live] = tx.domainEvent.create.mock.calls.map(
      ([args]) => args.data,
    );
    expect(past.history).toBe(true);
    expect(past.occurredAt.getTime() - june.getTime()).toBeLessThan(5_000);
    expect(live.history).toBe(false);
    expect(Date.now() - live.occurredAt.getTime()).toBeLessThan(5_000);
  });

  it('looks the brand of a location up once', async () => {
    const { tx, publisher, run } = publisherWithTx();
    const input = { locationId: 'loc-1', actor, data: { value: 1 } };
    await inTransaction(run, () => publisher.publish(Happened, input));
    await inTransaction(run, () => publisher.publish(Happened, input));
    expect(tx.location.findUnique).toHaveBeenCalledTimes(1);
    expect(tx.domainEvent.create.mock.calls[1][0].data.brandId).toBe('brand-1');
  });

  it('refuses an audit entry without a brand', async () => {
    const { publisher, run } = publisherWithTx();
    await expect(
      inTransaction(run, () =>
        publisher.publish(Happened, {
          actor,
          data: { value: 3 },
          audit: {} as never,
        }),
      ),
    ).rejects.toThrow('no brand or location');
  });
});

function row(id: string) {
  return {
    id,
    type: 'test.happened',
    version: 1,
    brandId: 'brand-1',
    locationId: null,
    actorId: null,
    actorName: 'Система',
    actorRole: 'SYSTEM',
    subjectType: null,
    subjectId: null,
    data: { value: 1 },
    occurredAt: new Date('2026-12-04T10:00:00Z'),
    dispatchedAt: null,
    deliverAt: null as Date | null,
    history: false,
  };
}

function relayWith(rows: ReturnType<typeof row>[], ready = true) {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue(rows),
    domainEvent: {
      updateMany: vi.fn().mockResolvedValue({ count: rows.length }),
    },
  };
  const db = {
    $transaction: vi.fn((work: (t: unknown) => unknown) => work(tx)),
  };
  const boss = { publish: vi.fn().mockResolvedValue(undefined) };
  const config = { get: () => ({ role: 'api' }) };
  const relay = new DomainEventRelay(
    testDb(db),
    { ready, boss } as never,
    config as never,
  );
  return { relay, tx, db, boss };
}

describe('DomainEventRelay', () => {
  it('publishes waiting events and marks them in one transaction', async () => {
    const { relay, tx, boss } = relayWith([row('e-1'), row('e-2')]);
    expect(await relay.dispatchBatch()).toBe(2);
    expect(boss.publish).toHaveBeenCalledTimes(2);
    expect(boss.publish.mock.calls[0][0]).toBe('test.happened');
    expect(boss.publish.mock.calls[0][1]).toMatchObject({
      id: 'e-1',
      subject: null,
    });
    expect(boss.publish.mock.calls[0][2]).toHaveProperty('db');
    expect(tx.domainEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['e-1', 'e-2'] } },
      data: { dispatchedAt: expect.any(Date) },
    });
  });

  it('hands a delayed event over at once, as a job that starts at its time', async () => {
    const deliverAt = new Date('2026-12-05T09:00:00Z');
    const { relay, boss } = relayWith([{ ...row('e-1'), deliverAt }]);
    await relay.dispatchBatch();
    expect(boss.publish.mock.calls[0][2]).toMatchObject({
      startAfter: deliverAt,
    });
  });

  it('an event of a history import waits behind the live ones', async () => {
    const { relay, boss } = relayWith([
      row('live'),
      { ...row('past'), history: true },
    ]);
    await relay.dispatchBatch();
    const [live, past] = boss.publish.mock.calls;
    expect(live[1]).not.toHaveProperty('history');
    expect(live[2]).not.toHaveProperty('priority');
    expect(past[1]).toMatchObject({ history: true });
    expect(past[2].priority).toBeLessThan(0);
  });

  it('runs once more when woken during a run, and only once', async () => {
    const { relay, db } = relayWith([]);
    let release!: () => void;
    db.$transaction.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(0))),
    );
    const first = relay.tick();
    void relay.tick();
    void relay.tick();
    release();
    await first;
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });

  it('does nothing while the queue is not ready', async () => {
    const { relay, db } = relayWith([row('e-1')], false);
    await relay.tick();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('turns a row into a message without empty actor id', () => {
    const message = toMessage(row('e-3') as never);
    expect(message.actor).toEqual({ name: 'Система', role: 'SYSTEM' });
    expect(message.occurredAt).toBe('2026-12-04T10:00:00.000Z');
  });
});

describe('DomainEventSubscribers.dispatch', () => {
  const subscribers = new DomainEventSubscribers(
    {} as never,
    {} as never,
    { get: () => ({ role: 'api' }) } as never,
    {} as never,
    {} as never,
  );
  const message = { type: 'test.happened' } as DomainEventMessage;

  it('runs every handler of the type in order', async () => {
    const calls: string[] = [];
    await subscribers.dispatch(
      {
        queue: 'q',
        versions: new Map(),
        handlers: new Map([
          [
            'test.happened',
            [async () => calls.push('a'), async () => calls.push('b')],
          ],
        ]),
      },
      message,
    );
    expect(calls).toEqual(['a', 'b']);
  });

  it('acks a type nobody handles any more', async () => {
    await expect(
      subscribers.dispatch(
        { queue: 'q', handlers: new Map(), versions: new Map() },
        message,
      ),
    ).resolves.toBeUndefined();
  });

  it('fails the job when a handler fails, so it is retried', async () => {
    await expect(
      subscribers.dispatch(
        {
          queue: 'q',
          versions: new Map(),
          handlers: new Map([
            ['test.happened', [() => Promise.reject(new Error('boom'))]],
          ]),
        },
        message,
      ),
    ).rejects.toThrow('boom');
  });
});

describe('DomainEventSubscribers.dispatch version check', () => {
  const LOST = 'klendo_domain_events_lost_total';
  afterEach(() => vi.restoreAllMocks());

  function setup() {
    const metrics = new MetricsService();
    const boss = { send: vi.fn().mockResolvedValue('job-1') };
    const subscribers = new DomainEventSubscribers(
      {} as never,
      { boss } as never,
      { get: () => ({ role: 'api' }) } as never,
      new DomainEventMetrics(metrics, {} as never),
      {} as never,
    );
    const handler = vi.fn().mockResolvedValue(undefined);
    const routes = {
      queue: 'q',
      handlers: new Map([['test.happened', [handler]]]),
      versions: new Map([['test.happened', 1]]),
    };
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    return { metrics, boss, subscribers, handler, routes, logged };
  }

  it('hands an event of the expected version to the handlers', async () => {
    const { boss, subscribers, handler, routes } = setup();
    const message = {
      id: 'e-1',
      type: 'test.happened',
      version: 1,
    } as DomainEventMessage;
    await subscribers.dispatch(routes, message);
    expect(handler).toHaveBeenCalledWith(message);
    expect(boss.send).not.toHaveBeenCalled();
  });

  it('sends an event of another version to the dead-letter queue, not to the handlers', async () => {
    const { metrics, boss, subscribers, handler, routes, logged } = setup();
    const message = {
      id: 'e-2',
      type: 'test.happened',
      version: 2,
    } as DomainEventMessage;
    await expect(
      subscribers.dispatch(routes, message),
    ).resolves.toBeUndefined();
    expect(handler).not.toHaveBeenCalled();
    expect(boss.send).toHaveBeenCalledWith('q.dead-letter', message);
    expect(logged).toHaveBeenCalledWith(
      'domain event version mismatch: queue=q type=test.happened eventId=e-2 locationId=- got=2 expected=1, sent to q.dead-letter',
    );
    expect(
      await metricValue(metrics.registry, LOST, {
        queue: 'q',
        type: 'test.happened',
      }),
    ).toBe(1);
  });

  it('a subscriber naming two versions of one type fails to start', () => {
    const V2 = defineDomainEvent<{ value: number }>('test.happened', 2);
    @DomainEventSubscriber('mixed.events')
    class MixedSubscriber {
      @OnDomainEvent(Happened)
      async first(): Promise<void> {}

      @OnDomainEvent(V2)
      async second(): Promise<void> {}
    }
    expect(() => domainEventRoutesOf(new MixedSubscriber())).toThrow(
      'MixedSubscriber handles test.happened in versions 1 and 2',
    );
  });

  it('reads the version each type is handled in from the decorators', () => {
    const V3 = defineDomainEvent<{ value: number }>('test.other', 3);
    @DomainEventSubscriber('versions.events')
    class VersionedSubscriber {
      @OnDomainEvent(Happened, V3)
      async handle(): Promise<void> {}
    }
    const routes = domainEventRoutesOf(new VersionedSubscriber());
    expect(Object.fromEntries(routes!.versions)).toEqual({
      'test.happened': 1,
      'test.other': 3,
    });
  });
});

describe('DomainEventSubscribers.work', () => {
  const LOST = 'klendo_domain_events_lost_total';
  const message = { id: 'e-9', type: 'test.happened' } as DomainEventMessage;

  function setup(handler: () => Promise<unknown>) {
    const metrics = new MetricsService();
    const subscribers = new DomainEventSubscribers(
      {} as never,
      {} as never,
      { get: () => ({ role: 'api' }) } as never,
      new DomainEventMetrics(metrics, {} as never),
      {} as never,
    );
    const subscriber = {
      queue: 'q',
      versions: new Map(),
      handlers: new Map([['test.happened', [handler]]]),
    };
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    return { metrics, subscribers, subscriber, logged };
  }

  afterEach(() => vi.restoreAllMocks());

  it('a failure before the last attempt is only thrown for the retry', async () => {
    const { metrics, subscribers, subscriber, logged } = setup(() =>
      Promise.reject(new Error('boom')),
    );
    await expect(
      subscribers.work(subscriber, {
        data: message,
        retryCount: 4,
        retryLimit: 5,
      }),
    ).rejects.toThrow('boom');
    expect(logged).not.toHaveBeenCalled();
    expect(await metricValue(metrics.registry, LOST)).toBeUndefined();
  });

  it('a failure on the last attempt is logged and counted, and still thrown', async () => {
    const { metrics, subscribers, subscriber, logged } = setup(() =>
      Promise.reject(new Error('boom')),
    );
    await expect(
      subscribers.work(subscriber, {
        data: message,
        retryCount: 5,
        retryLimit: 5,
      }),
    ).rejects.toThrow('boom');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      'domain event lost: queue=q type=test.happened eventId=e-9 locationId=- error=boom',
    );
    expect(
      await metricValue(metrics.registry, LOST, {
        queue: 'q',
        type: 'test.happened',
      }),
    ).toBe(1);
  });

  it('a success on the last attempt is neither logged nor counted', async () => {
    const { metrics, subscribers, subscriber, logged } = setup(() =>
      Promise.resolve(),
    );
    await subscribers.work(subscriber, {
      data: message,
      retryCount: 5,
      retryLimit: 5,
    });
    expect(logged).not.toHaveBeenCalled();
    expect(await metricValue(metrics.registry, LOST)).toBeUndefined();
  });
});

describe('DomainEventInbox', () => {
  it('the first claim of an event by a consumer wins, a redelivery does not', async () => {
    const seen = new Set<string>();
    const tx = {
      domainEventInbox: {
        createMany: vi.fn(
          async ({
            data,
          }: {
            data: { eventId: string; consumer: string }[];
          }) => {
            const key = `${data[0].eventId}:${data[0].consumer}`;
            if (seen.has(key)) return { count: 0 };
            seen.add(key);
            return { count: 1 };
          },
        ),
      },
    } as unknown as Prisma.TransactionClient;
    const inbox = new DomainEventInbox(testDb());
    const message = { id: 'e-1' };

    expect(
      await inTransaction(tx, () => inbox.claim(message, 'a.events')),
    ).toBe(true);
    expect(
      await inTransaction(tx, () => inbox.claim(message, 'a.events')),
    ).toBe(false);
    expect(
      await inTransaction(tx, () => inbox.claim(message, 'b.events')),
    ).toBe(true);
    expect(tx.domainEventInbox.createMany).toHaveBeenCalledWith({
      data: [{ eventId: 'e-1', consumer: 'a.events' }],
      skipDuplicates: true,
    });
  });
});

describe('DomainEventsCron', () => {
  it('forgets events and consumer marks older than the retention', async () => {
    const db = {
      domainEvent: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
      domainEventInbox: { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) },
    };
    const cron = new DomainEventsCron(testDb(db), {} as never);
    const now = new Date('2026-12-04T04:00:00Z');
    expect(await cron.purgeOld(now)).toBe(2);
    const before = new Date('2026-11-04T04:00:00Z');
    expect(db.domainEvent.deleteMany).toHaveBeenCalledWith({
      where: { dispatchedAt: { lt: before } },
    });
    expect(db.domainEventInbox.deleteMany).toHaveBeenCalledWith({
      where: { handledAt: { lt: before } },
    });
  });
});

describe('DomainEventSubscribers.onApplicationBootstrap', () => {
  @DomainEventSubscriber('things.events')
  class ThingSubscriber {
    @OnDomainEvent(Happened)
    async handle(): Promise<void> {}
  }

  async function bootstrap(role: string) {
    const boss = {
      createQueue: vi.fn(),
      updateQueue: vi.fn(),
      subscribe: vi.fn(),
      work: vi.fn(),
    };
    const jobQueue = {
      onReady: async (listener: (b: unknown) => Promise<void>) =>
        listener(boss),
    };
    const discovery = {
      getProviders: () => [
        { instance: new ThingSubscriber(), metatype: ThingSubscriber },
        { instance: { other: true }, metatype: Object },
      ],
    };
    const metrics = { watchDeadLetter: vi.fn() };
    const deadLetters = {
      watch: vi.fn(),
      replayAll: vi.fn().mockResolvedValue(0),
    };
    await new DomainEventSubscribers(
      discovery as never,
      jobQueue as never,
      { get: () => ({ role }) } as never,
      metrics as never,
      deadLetters as never,
    ).onApplicationBootstrap();
    return { boss, metrics, deadLetters };
  }

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('gives each queue a dead-letter queue, created first', async () => {
    const { boss } = await bootstrap('worker');
    expect(boss.createQueue.mock.calls.map(([name]) => name)).toEqual([
      'things.events.dead-letter',
      'things.events',
    ]);
    expect(boss.updateQueue).toHaveBeenCalledWith(
      'things.events',
      expect.objectContaining({
        deadLetter: 'things.events.dead-letter',
        retryLimit: 5,
      }),
    );
    expect(boss.subscribe).toHaveBeenCalledWith(
      'test.happened',
      'things.events',
    );
  });

  it('works the queue with the shortest poll pg-boss allows', async () => {
    const { boss, metrics } = await bootstrap('worker');
    expect(boss.work).toHaveBeenCalledWith(
      'things.events',
      expect.objectContaining({ pollingIntervalSeconds: 0.5 }),
      expect.any(Function),
    );
    expect(metrics.watchDeadLetter).toHaveBeenCalledWith(
      'things.events',
      'things.events.dead-letter',
    );
  });

  it('a worker replays what its queues gave up, right after start', async () => {
    const { deadLetters } = await bootstrap('worker');
    expect(deadLetters.watch).toHaveBeenCalledWith('things.events');
    expect(deadLetters.replayAll).toHaveBeenCalledTimes(1);
  });

  it('an api replica only creates the queues', async () => {
    const { boss, metrics, deadLetters } = await bootstrap('api');
    expect(boss.createQueue).toHaveBeenCalledTimes(2);
    expect(boss.work).not.toHaveBeenCalled();
    expect(metrics.watchDeadLetter).not.toHaveBeenCalled();
    expect(deadLetters.replayAll).not.toHaveBeenCalled();
  });

  it('an event of a history import is handled on its own clock, or not at all', async () => {
    const seen: { now: Date; inHistory: boolean }[] = [];
    class CountingSubscriber {
      @OnDomainEvent(Happened)
      onHappened() {
        seen.push({ now: actionNow(), inHistory: isInHistory() });
        return Promise.resolve();
      }
    }
    @DomainEventSubscriber('counts.events')
    class Counts extends CountingSubscriber {}
    @DomainEventSubscriber('notices.events', { skipsHistory: true })
    class Notices extends CountingSubscriber {}
    const subscribers = new DomainEventSubscribers(
      {} as never,
      {} as never,
      { get: () => ({ role: 'api' }) } as never,
      {} as never,
      {} as never,
    );
    const live = {
      type: 'test.happened',
      version: 1,
      occurredAt: '2026-06-10T09:00:00.000Z',
    } as DomainEventMessage;
    const past = { ...live, history: true as const };

    await subscribers.dispatch(domainEventRoutesOf(new Notices())!, past);
    expect(seen).toEqual([]);
    await subscribers.dispatch(domainEventRoutesOf(new Notices())!, live);
    await subscribers.dispatch(domainEventRoutesOf(new Counts())!, past);
    expect(seen.map((call) => call.inHistory)).toEqual([false, true]);
    expect(Date.now() - seen[0].now.getTime()).toBeLessThan(5_000);
    expect(
      seen[1].now.getTime() - Date.parse(past.occurredAt),
    ).toBeLessThan(5_000);
  });

  it('routes are read from the decorators of the instance', () => {
    const routes = domainEventRoutesOf(new ThingSubscriber());
    expect(routes?.queue).toBe('things.events');
    expect([...routes!.handlers.keys()]).toEqual(['test.happened']);
    expect(domainEventRoutesOf({})).toBeNull();
  });
});

describe('DomainEventMetrics dead letters', () => {
  const GAUGE = 'klendo_domain_events_dead_letter';

  it('reports the jobs waiting in each dead-letter queue under its subscriber queue', async () => {
    const service = new MetricsService();
    const getQueues = vi
      .fn()
      .mockResolvedValue([{ name: 'a.events.dead-letter', queuedCount: 2 }]);
    const metrics = new DomainEventMetrics(service, {
      ready: true,
      boss: { getQueues },
    } as never);
    expect(await metricValue(service.registry, GAUGE)).toBeUndefined();
    metrics.watchDeadLetter('a.events', 'a.events.dead-letter');
    expect(
      await metricValue(service.registry, GAUGE, { queue: 'a.events' }),
    ).toBe(2);
    expect(getQueues).toHaveBeenCalledWith(['a.events.dead-letter']);
  });
});

describe('withSubjectLock', () => {
  it('takes a transaction lock on the subject', async () => {
    const tx = { $executeRaw: vi.fn().mockResolvedValue(1) };
    await inTransaction(tx, () =>
      withSubjectLock({ type: 'BOOKING', id: 'b-1' }),
    );
    const [sql, key] = tx.$executeRaw.mock.calls[0] as [string[], string];
    expect(sql.join('?')).toContain(
      'pg_advisory_xact_lock(hashtextextended(?, 0))',
    );
    expect(key).toBe('["domain-subject","BOOKING","b-1"]');
  });
});

describe('replayDomainEvent', () => {
  function setup(found = true) {
    const db = {
      domainEvent: {
        findUnique: vi.fn().mockResolvedValue(found ? row('e-1') : null),
      },
    };
    const boss = {
      publish: vi.fn(),
      send: vi.fn(),
      getQueue: vi.fn().mockResolvedValue({ name: 'a.events' }),
    };
    return { db, boss };
  }

  it('sends the event to one queue', async () => {
    const { db, boss } = setup();
    await expect(
      replayDomainEvent(db as never, boss as never, 'e-1', 'a.events'),
    ).resolves.toEqual({
      eventId: 'e-1',
      type: 'test.happened',
      queue: 'a.events',
    });
    expect(boss.send).toHaveBeenCalledWith(
      'a.events',
      toMessage(row('e-1') as never),
    );
    expect(boss.publish).not.toHaveBeenCalled();
  });

  it('fans out to every subscriber without a queue', async () => {
    const { db, boss } = setup();
    await replayDomainEvent(db as never, boss as never, 'e-1');
    expect(boss.publish).toHaveBeenCalledWith(
      'test.happened',
      toMessage(row('e-1') as never),
    );
  });

  it('refuses an event that is not kept', async () => {
    const { db, boss } = setup(false);
    await expect(
      replayDomainEvent(db as never, boss as never, 'e-1'),
    ).rejects.toThrow('not found');
  });
});

describe('RecordingPublisher', () => {
  it('finds a published event by type and part of its data', async () => {
    const events = new RecordingPublisher();
    const tx = {} as Prisma.TransactionClient;
    await inTransaction(tx, () =>
      events.publisher.publish(Happened, {
        actor,
        data: { value: 7 },
      }),
    );
    expect(events.expectPublished(Happened, { value: 7 }).tx).toBe(tx);
    expect(() => events.expectPublished(Happened, { value: 8 })).toThrow();
    expect(() => events.expectNotPublished(Happened)).toThrow();
  });
});
