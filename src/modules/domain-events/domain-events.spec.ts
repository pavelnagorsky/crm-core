import { Prisma } from '@prisma/client';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { defineDomainEvent } from './define-domain-event.js';
import { DomainEventPublisher } from './services/domain-event-publisher.service.js';
import {
  DomainEventRelay,
  toMessage,
} from './services/domain-event-relay.service.js';
import { DomainEventSubscribers } from './services/domain-event-subscribers.service.js';
import { DomainEventMessage } from './interfaces/domain-event-message.interface.js';

const Happened = defineDomainEvent<{ value: number }>('test.happened');
const actor = { id: 'user-1', name: 'Анна', role: AuditActorRole.STAFF };

function publisherWithTx() {
  const tx = {
    domainEvent: { create: vi.fn().mockResolvedValue({ id: 'event-1' }) },
    location: { findUnique: vi.fn().mockResolvedValue({ brandId: 'brand-1' }) },
  };
  const audit = { record: vi.fn().mockResolvedValue({}) };
  const publisher = new DomainEventPublisher(audit as never);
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
    const id = await publisher.publish(run, Happened, {
      locationId: 'loc-1',
      actor,
      subject: { type: 'THING', id: 'thing-1' },
      data: { value: 1 },
    });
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
    await publisher.publish(run, Happened, {
      brandId: 'brand-2',
      actor,
      data: { value: 2 },
      audit: entry,
      occurredAt,
    });
    expect(audit.record).toHaveBeenCalledWith(run, {
      ...(entry as object),
      brandId: 'brand-2',
      locationId: null,
      occurredAt,
      actor,
    });
  });

  it('refuses an audit entry without a brand', async () => {
    const { publisher, run } = publisherWithTx();
    await expect(
      publisher.publish(run, Happened, {
        actor,
        data: { value: 3 },
        audit: {} as never,
      }),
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
    db as never,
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
    {} as never,
    {} as never,
    { get: () => ({ role: 'api' }) } as never,
  );
  const message = { type: 'test.happened' } as DomainEventMessage;

  it('runs every handler of the type in order', async () => {
    const calls: string[] = [];
    await subscribers.dispatch(
      {
        queue: 'q',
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
      subscribers.dispatch({ queue: 'q', handlers: new Map() }, message),
    ).resolves.toBeUndefined();
  });

  it('fails the job when a handler fails, so it is retried', async () => {
    await expect(
      subscribers.dispatch(
        {
          queue: 'q',
          handlers: new Map([
            ['test.happened', [() => Promise.reject(new Error('boom'))]],
          ]),
        },
        message,
      ),
    ).rejects.toThrow('boom');
  });
});
