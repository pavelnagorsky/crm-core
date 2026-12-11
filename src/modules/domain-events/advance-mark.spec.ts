import { describe, expect, it } from 'vitest';
import { advanceMark } from './advance-mark.js';
import { expectOrderIndependent } from './testing/expect-order-independent.js';

/** A mark table in memory with the same statements the real ones run. */
function table() {
  const rows = new Map<string, number | null>();
  const statements = (id: string, version: number) => ({
    create: () => {
      if (rows.has(id)) return Promise.resolve({ count: 0 });
      rows.set(id, version);
      return Promise.resolve({ count: 1 });
    },
    overwriteIfOlder: () => {
      const stored = rows.get(id);
      if (stored !== null && stored !== undefined && stored >= version)
        return Promise.resolve({ count: 0 });
      rows.set(id, version);
      return Promise.resolve({ count: 1 });
    },
  });
  return { rows, statements };
}

describe('advanceMark', () => {
  it('creates the mark, moves it forward and refuses to move it back', async () => {
    const { rows, statements } = table();
    expect(await advanceMark(statements('a', 2))).toBe(true);
    expect(await advanceMark(statements('a', 5))).toBe(true);
    expect(await advanceMark(statements('a', 3))).toBe(false);
    expect(await advanceMark(statements('a', 5))).toBe(false);
    expect(rows.get('a')).toBe(5);
  });

  it('ends at the highest version in every order, with repeats', async () => {
    const { rows, statements } = table();
    await expectOrderIndependent({
      events: [1, 4, 2, 3],
      arrange: () => {
        rows.clear();
        return Promise.resolve();
      },
      deliver: async (version) => {
        await advanceMark(statements('a', version));
      },
      read: () => Promise.resolve(rows.get('a')),
    });
    expect(rows.get('a')).toBe(4);
  });
});

describe('expectOrderIndependent', () => {
  it('fails for a handler that depends on the order', async () => {
    let last = 0;
    await expect(
      expectOrderIndependent({
        events: [1, 2, 3],
        arrange: () => {
          last = 0;
          return Promise.resolve();
        },
        deliver: (event) => {
          last = event;
          return Promise.resolve();
        },
        read: () => Promise.resolve(last),
      }),
    ).rejects.toThrow(/differs/);
  });

  it('refuses more than 5 events', async () => {
    await expect(
      expectOrderIndependent({
        events: [1, 2, 3, 4, 5, 6],
        arrange: () => Promise.resolve(),
        deliver: () => Promise.resolve(),
        read: () => Promise.resolve(0),
      }),
    ).rejects.toThrow(/up to 5/);
  });
});
