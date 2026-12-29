import { Logger } from '@nestjs/common';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { DomainEventsFacade } from '../domain-events.facade.js';
import { DomainEventDeadLetters } from './domain-event-dead-letters.service.js';

function row(id: string) {
  return {
    id,
    type: 'booking.updated',
    version: 1,
    occurredAt: new Date('2026-12-06T10:00:00Z'),
    brandId: 'brand',
    locationId: 'location',
    actorId: null,
    actorName: 'Система',
    actorRole: 'SYSTEM',
    subjectType: null,
    subjectId: null,
    data: { bookingId: 'b-1' },
  };
}

function job(id: string, eventId: string) {
  return {
    id,
    data: { id: eventId, type: 'booking.updated', locationId: 'location' },
  };
}

function setup(jobs: ReturnType<typeof job>[], kept: string[]) {
  const boss = {
    findJobs: vi.fn().mockResolvedValue(jobs),
    getQueue: vi.fn().mockResolvedValue({ name: 'payroll.earnings' }),
    send: vi.fn().mockResolvedValue('new-job'),
    publish: vi.fn(),
    deleteJob: vi.fn(),
  };
  const db = {
    domainEvent: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(kept.includes(where.id) ? row(where.id) : null),
      ),
    },
  };
  const deadLetters = new DomainEventDeadLetters(testDb(db), {
    ready: true,
    boss,
    replayDeadLetters: vi.fn().mockResolvedValue(0),
  } as never);
  deadLetters.watch('payroll.earnings');
  return { boss, deadLetters };
}

describe('DomainEventDeadLetters', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('sends every given-up event to its queue again and empties the dead-letter queue', async () => {
    const { boss, deadLetters } = setup(
      [job('j-1', 'e-1'), job('j-2', 'e-2')],
      ['e-1', 'e-2'],
    );

    await expect(deadLetters.replayAll()).resolves.toBe(2);

    expect(boss.findJobs).toHaveBeenCalledWith('payroll.earnings.dead-letter', {
      queued: true,
      limit: 100,
    });
    expect(
      boss.send.mock.calls.map(([queue, message]) => [queue, message.id]),
    ).toEqual([
      ['payroll.earnings', 'e-1'],
      ['payroll.earnings', 'e-2'],
    ]);
    expect(boss.deleteJob).toHaveBeenCalledWith(
      'payroll.earnings.dead-letter',
      'j-1',
    );
    expect(boss.deleteJob).toHaveBeenCalledWith(
      'payroll.earnings.dead-letter',
      'j-2',
    );
  });

  it('logs an event that is no longer kept as lost for good and drops its job', async () => {
    const { boss, deadLetters } = setup([job('j-1', 'gone')], []);
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    await expect(deadLetters.replayAll()).resolves.toBe(0);

    expect(boss.send).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(
      'domain event lost for good: queue=payroll.earnings type=booking.updated eventId=gone locationId=location error=event not kept',
    );
    expect(boss.deleteJob).toHaveBeenCalledWith(
      'payroll.earnings.dead-letter',
      'j-1',
    );
  });

  it('keeps a job whose replay failed for the next run', async () => {
    const { boss, deadLetters } = setup([job('j-1', 'e-1')], ['e-1']);
    boss.send.mockRejectedValue(new Error('queue down'));

    await expect(deadLetters.replayAll()).resolves.toBe(0);

    expect(boss.deleteJob).not.toHaveBeenCalled();
  });

  it('does nothing while the queue is down', async () => {
    const deadLetters = new DomainEventDeadLetters(testDb(), {
      ready: false,
    } as never);
    deadLetters.watch('payroll.earnings');
    await expect(deadLetters.replayAll()).resolves.toBe(0);
  });
});

describe('DomainEventsFacade', () => {
  function setup(event: { id: string } | null, rows: unknown[]) {
    const db = {
      location: {
        findUnique: vi.fn().mockResolvedValue({ brandId: 'brand-1' }),
      },
      domainEvent: { findFirst: vi.fn().mockResolvedValue(event) },
      $queryRaw: vi.fn().mockResolvedValue(rows),
    };
    return { db, facade: new DomainEventsFacade(testDb(db), {} as never) };
  }

  it('is pending while an event of the location or its brand waits for the relay', async () => {
    const { db, facade } = setup({ id: 'e-1' }, []);
    await expect(
      facade.pending('payroll.earnings', 'location-1'),
    ).resolves.toBe(true);
    expect(db.domainEvent.findFirst).toHaveBeenCalledWith({
      where: {
        dispatchedAt: null,
        OR: [
          { locationId: 'location-1' },
          { locationId: null, brandId: 'brand-1' },
        ],
      },
      select: { id: true },
    });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('is pending while a job of the queue waits, runs or retries', async () => {
    const { facade } = setup(null, [{ pending: true }]);
    await expect(
      facade.pending('payroll.earnings', 'location-1'),
    ).resolves.toBe(true);
  });

  it('lists each given-up event once', async () => {
    const message = { id: 'e-1', type: 'booking.updated' };
    const { db, facade } = setup(null, [
      { data: message },
      { data: message },
      { data: { id: 'e-2', type: 'order.voided' } },
    ]);
    const failed = await facade.failed('payroll.earnings', 'location-1');
    expect(failed.map((item) => item.id)).toEqual(['e-1', 'e-2']);
    const [sql, ...values] = db.$queryRaw.mock.calls[0] as [
      string[],
      ...unknown[],
    ];
    expect(sql.join('?')).toContain('pgboss.job');
    expect(values).toContain('payroll.earnings.dead-letter');
  });
});

describe('DomainEventsFacade.brandBacklog', () => {
  it('waits only for queues that still have a subscriber', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ pending: 0, failed: 0 }]);
    const facade = new DomainEventsFacade(testDb({ $queryRaw: queryRaw }), {
      queues: () => ['live.events'],
    } as never);
    await facade.brandBacklog('brand-1');
    const values = queryRaw.mock.calls[0].slice(1);
    expect(values).toContainEqual(['live.events', 'live.events.dead-letter']);
  });
});
