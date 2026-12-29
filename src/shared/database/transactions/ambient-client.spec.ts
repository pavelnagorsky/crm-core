import { Logger } from '@nestjs/common';
import { ambientClient } from './ambient-client.js';
import {
  afterCommit,
  isInTransaction,
  requireTransaction,
} from './transaction-context.js';

/** Separate doubles of the pool and the transaction, so a query that takes the wrong one is seen. */
function setup() {
  const order: string[] = [];
  const tx = {
    booking: { count: vi.fn(async () => 'tx') },
    $queryRaw: vi.fn(async () => 'tx'),
  };
  class Pool {
    booking = { count: vi.fn(async () => 'pool') };
    $queryRaw = vi.fn(async () => 'pool');
    connection = 'connected';
    $transaction = vi.fn(async (work: any, _options?: object) => {
      if (typeof work !== 'function') return Promise.all(work);
      const result = await work(tx);
      order.push('commit');
      return result;
    });
    async $connect() {
      return this.connection;
    }
    get poolStats() {
      return 'stats';
    }
  }
  const pool = new Pool();
  // A Prisma client hides its prototype the same way.
  const client = new Proxy(pool, { getPrototypeOf: () => Object.prototype });
  return { tx, pool, order, db: ambientClient(client) };
}

describe('ambientClient', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('reads the pool outside a transaction and the transaction inside', async () => {
    const { db, tx } = setup();
    await expect(db.booking.count()).resolves.toBe('pool');
    await db.$transaction(async (...given: unknown[]) => {
      expect(given).toEqual([]);
      expect(requireTransaction()).toBe(tx);
      await expect(db.booking.count()).resolves.toBe('tx');
      await expect(db.$queryRaw()).resolves.toBe('tx');
    });
    expect(isInTransaction()).toBe(false);
    await expect(db.booking.count()).resolves.toBe('pool');
  });

  it('keeps the members of the client itself inside a transaction', async () => {
    const { db } = setup();
    await db.$transaction(async () => {
      expect(db.poolStats).toBe('stats');
      await expect(db.$connect()).resolves.toBe('connected');
    });
  });

  it('joins a transaction opened inside another, with the same client', async () => {
    const { db, pool, tx } = setup();
    await db.$transaction(() =>
      db.$transaction(
        async () => {
          expect(requireTransaction()).toBe(tx);
          await expect(db.booking.count()).resolves.toBe('tx');
        },
        { timeout: 1 },
      ),
    );
    expect(pool.$transaction).toHaveBeenCalledOnce();
  });

  it('runs a list of queries outside a transaction as Prisma does', async () => {
    const { db, pool } = setup();
    await expect(
      db.$transaction([db.booking.count(), db.$queryRaw()]),
    ).resolves.toEqual(['pool', 'pool']);
    expect(pool.$transaction).toHaveBeenCalledOnce();
  });

  it('starts each query of a joined list after the previous one', async () => {
    const { db } = setup();
    const steps: string[] = [];
    const lazy = (name: string) => ({
      then: (resolve: (value: string) => void) => {
        steps.push(`start ${name}`);
        setTimeout(() => {
          steps.push(`end ${name}`);
          resolve(name);
        }, 2);
      },
    });
    await db.$transaction(() => db.$transaction([lazy('a'), lazy('b')]));
    expect(steps).toEqual(['start a', 'end a', 'start b', 'end b']);
  });

  it('runs a list of queries in the open transaction', async () => {
    const { db, pool } = setup();
    await expect(
      db.$transaction(() =>
        db.$transaction([db.booking.count(), db.$queryRaw()]),
      ),
    ).resolves.toEqual(['tx', 'tx']);
    expect(pool.$transaction).toHaveBeenCalledOnce();
  });

  it('refuses to join with another isolation level', async () => {
    const { db } = setup();
    const inner = (isolationLevel: string) => () =>
      db.$transaction(async () => 'done', { isolationLevel });
    await expect(db.$transaction(inner('RepeatableRead'))).rejects.toThrow(
      'cannot join',
    );
    // Caught or not, the outer transaction does not commit without the inner work.
    await expect(
      db.$transaction(() => inner('RepeatableRead')().catch(() => 'caught')),
    ).rejects.toThrow('cannot join');
    await expect(db.$transaction(inner('ReadCommitted'))).resolves.toBe('done');
    await expect(
      db.$transaction(inner('RepeatableRead'), {
        isolationLevel: 'RepeatableRead',
      }),
    ).resolves.toBe('done');
  });

  it('fails the outer transaction after a caught failure of a joined one', async () => {
    const { db } = setup();
    const failure = new Error('inner');
    const swallow = () =>
      db
        .$transaction(async () => {
          throw failure;
        })
        .catch(() => undefined);
    await expect(
      db.$transaction(async () => {
        await swallow();
        await expect(db.booking.count()).resolves.toBe('tx');
        return 'committed';
      }),
    ).rejects.toBe(failure);
    const own = new Error('own');
    await expect(
      db.$transaction(async () => {
        await swallow();
        throw own;
      }),
    ).rejects.toBe(own);
  });

  it('refuses a query of code that outlived its transaction', async () => {
    const { db } = setup();
    let late!: Promise<unknown>;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await db.$transaction(async () => {
      late = gate.then(() => db.booking.count());
    });
    release();
    await expect(late).rejects.toThrow('is over');
  });

  it('refuses it after a rollback too, as a rejection of `$transaction`', async () => {
    const { db } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let late!: Promise<unknown>[];
    await db
      .$transaction(async () => {
        late = [
          gate.then(() => db.booking.count()),
          gate.then(() => {
            // Of the client itself: open to anybody at any time.
            expect(db.poolStats).toBe('stats');
            return db.$transaction(async () => 'late').catch((e: Error) => e);
          }),
        ];
        throw new Error('rollback');
      })
      .catch(() => undefined);
    release();
    await expect(late[0]).rejects.toThrow('is over');
    await expect(late[1]).resolves.toMatchObject({
      message: expect.stringContaining('is over'),
    });
  });

  it('keeps transactions that run side by side apart', async () => {
    const clients = [{ id: 0 }, { id: 1 }];
    let next = 0;
    const db = ambientClient({
      $transaction: (work: (tx: object) => Promise<unknown>) =>
        work(clients[next++]),
    } as any);
    const seen = await Promise.all(
      clients.map(() =>
        db.$transaction(async () => {
          const before = requireTransaction();
          await new Promise((resolve) => setTimeout(resolve, 5));
          return [before, requireTransaction()];
        }),
      ),
    );
    expect(seen).toEqual(clients.map((client) => [client, client]));
  });

  describe('retryLabel', () => {
    const deadlock = Object.assign(new Error('deadlock'), { code: 'P2034' });

    it('runs the whole transaction again and hides the label from Prisma', async () => {
      const { db, pool } = setup();
      const effect = vi.fn();
      let runs = 0;
      await db.$transaction(
        async () => {
          await afterCommit(() => effect(runs));
          if (++runs === 1) throw deadlock;
        },
        { retryLabel: 'test', timeout: 7 },
      );
      expect(pool.$transaction).toHaveBeenCalledTimes(2);
      expect(pool.$transaction.mock.calls[0][1]).toEqual({ timeout: 7 });
      expect(effect).toHaveBeenCalledExactlyOnceWith(2);
    });

    it('leaves the retry of a joined transaction to the outer one', async () => {
      const { db } = setup();
      const inner = vi.fn(async () => {
        throw deadlock;
      });
      await expect(
        db.$transaction(() => db.$transaction(inner, { retryLabel: 'inner' })),
      ).rejects.toBe(deadlock);
      expect(inner).toHaveBeenCalledOnce();
    });
  });
});

describe('afterCommit', () => {
  afterEach(() => vi.restoreAllMocks());

  it('waits for the outer commit, then runs outside the transaction before it returns', async () => {
    const { db, order } = setup();
    await db.$transaction(async () => {
      await db.$transaction(() =>
        afterCommit(async () => {
          expect(isInTransaction()).toBe(false);
          order.push(String(await db.booking.count()));
        }),
      );
      order.push('work');
    });
    expect(order).toEqual(['work', 'commit', 'pool']);
  });

  it('is dropped when the commit itself fails', async () => {
    const effect = vi.fn();
    const db = ambientClient({
      $transaction: async (work: (tx: object) => Promise<unknown>) => {
        await work({});
        throw new Error('commit failed');
      },
    });
    await expect(db.$transaction(() => afterCommit(effect))).rejects.toThrow(
      'commit failed',
    );
    expect(effect).not.toHaveBeenCalled();
  });

  it('is dropped on a rollback', async () => {
    const { db } = setup();
    const effect = vi.fn();
    await expect(
      db.$transaction(async () => {
        await afterCommit(effect);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(effect).not.toHaveBeenCalled();
  });

  it('runs at once outside a transaction', async () => {
    const effect = vi.fn();
    await afterCommit(effect);
    expect(effect).toHaveBeenCalledOnce();
  });

  it('logs a failure and goes on: the change is saved', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { db } = setup();
    const next = vi.fn();
    await expect(
      db.$transaction(async () => {
        await afterCommit(() => Promise.reject(new Error('redis')));
        await afterCommit(next);
        return 'saved';
      }),
    ).resolves.toBe('saved');
    expect(next).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('requireTransaction', () => {
  it('throws outside a transaction', () => {
    expect(() => requireTransaction()).toThrow('inside $transaction');
  });
});
