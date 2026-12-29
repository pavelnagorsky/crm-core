import { inTransaction } from './testing/test-database.js';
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
  it('locks the scope alone by its 64-bit hash', async () => {
    const client = tx();
    await inTransaction(client, () => AdvisoryLock.xact('phone-code'));
    expect(call(client)).toEqual({
      sql: 'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
      key: '["phone-code"]',
    });
  });

  it('joins the scope and ids as a JSON array', async () => {
    const client = tx();
    await inTransaction(client, () =>
      AdvisoryLock.xact('price-levels', 'loc-1'),
    );
    expect(call(client).key).toBe('["price-levels","loc-1"]');
  });

  it('keeps ids with separators apart', async () => {
    const a = tx();
    const b = tx();
    await inTransaction(a, () => AdvisoryLock.xact('slot', 'a:b', 'c'));
    await inTransaction(b, () => AdvisoryLock.xact('slot', 'a', 'b:c'));
    expect(call(a).key).not.toBe(call(b).key);
  });
});
