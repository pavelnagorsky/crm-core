import { allLimited } from './all-limited.js';
import { mapLimit } from './map-limit.js';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 2));

describe('mapLimit', () => {
  it('keeps order and never exceeds the limit', async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await tick();
      running--;
      return n * 2;
    });
    expect(result).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });

  it('handles an empty list', async () => {
    await expect(mapLimit([], 4, () => Promise.resolve(1))).resolves.toEqual(
      [],
    );
  });

  it('stops starting calls after a failure', async () => {
    const started: number[] = [];
    await expect(
      mapLimit([1, 2, 3, 4, 5], 1, async (n) => {
        started.push(n);
        if (n === 2) throw new Error('boom');
        await tick();
        return n;
      }),
    ).rejects.toThrow('boom');
    expect(started).toEqual([1, 2]);
  });
});

describe('allLimited', () => {
  it('returns a typed tuple and limits concurrency', async () => {
    let running = 0;
    let peak = 0;
    const task =
      <V>(value: V) =>
      async () => {
        running++;
        peak = Math.max(peak, running);
        await tick();
        running--;
        return value;
      };
    const [a, b, c] = await allLimited(
      [task(1), task('two'), task(true), task(4), task(5)],
      2,
    );
    expect(a).toBe(1);
    expect(b).toBe('two');
    expect(c).toBe(true);
    expect(peak).toBe(2);
  });
});
