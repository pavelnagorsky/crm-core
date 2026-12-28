import { actionNow, isInHistory, runAt } from './action-clock.js';

const JUNE = new Date('2026-06-03T09:00:00.000Z');

describe('actionNow', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-27T12:00:00.000Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is the real time outside of runAt', () => {
    expect(actionNow()).toEqual(new Date('2026-12-27T12:00:00.000Z'));
    expect(isInHistory()).toBe(false);
  });

  it('is the given moment through awaits, and the clock goes on', async () => {
    await runAt(JUNE, async () => {
      expect(actionNow()).toEqual(JUNE);
      await Promise.resolve();
      vi.advanceTimersByTime(5);
      expect(actionNow().getTime()).toBe(JUNE.getTime() + 5);
      expect(isInHistory()).toBe(true);
    });
    expect(isInHistory()).toBe(false);
  });

  it('keeps the clocks of operations running side by side apart', async () => {
    const at = (iso: string) =>
      runAt(new Date(iso), async () => {
        await Promise.resolve();
        return actionNow().toISOString();
      });
    expect(
      await Promise.all([
        at('2026-06-03T09:00:00.000Z'),
        at('2026-07-04T10:00:00.000Z'),
      ]),
    ).toEqual(['2026-06-03T09:00:00.000Z', '2026-07-04T10:00:00.000Z']);
  });
});
