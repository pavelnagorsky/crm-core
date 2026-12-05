import { AdvisoryLock } from './advisory-lock.js';

function tx() {
  return { $executeRaw: vi.fn().mockResolvedValue(1) };
}

function call(client: ReturnType<typeof tx>): { sql: string; key: unknown } {
  const [strings, key] = client.$executeRaw.mock.calls[0] as [
    string[],
    unknown,
  ];
  return { sql: strings.join('?'), key };
}

describe('AdvisoryLock', () => {
  it('locks one part as is by its 64-bit hash', async () => {
    const client = tx();
    await AdvisoryLock.xact(client as never, 'phone-code');
    expect(call(client)).toEqual({
      sql: 'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      key: 'phone-code',
    });
  });

  it('joins several parts as a JSON array', async () => {
    const client = tx();
    await AdvisoryLock.xact(client as never, 'price-levels', 'loc-1');
    expect(call(client).key).toBe('["price-levels","loc-1"]');
  });

  it('takes a bigint as the lock key itself', async () => {
    const client = tx();
    await AdvisoryLock.xact(client as never, 42n);
    expect(call(client)).toEqual({
      sql: 'SELECT pg_advisory_xact_lock(?)',
      key: 42n,
    });
  });

  it('locks by the 32-bit hash for the keys that use it', async () => {
    const client = tx();
    await AdvisoryLock.xact32(client as never, 'payroll-sync:s-1');
    expect(call(client)).toEqual({
      sql: 'SELECT pg_advisory_xact_lock(hashtext(?))',
      key: 'payroll-sync:s-1',
    });
  });
});
