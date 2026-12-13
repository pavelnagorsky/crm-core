import { testLimitReached, testWindowStart } from './mailing-test-limit.rules.js';

describe('test-send limit', () => {
  it('counts the last 24 hours', () => {
    expect(testWindowStart(new Date('2026-12-13T10:00:00Z'))).toEqual(
      new Date('2026-12-12T10:00:00Z'),
    );
  });

  it('allows 10 test messages', () => {
    expect(testLimitReached(0)).toBe(false);
    expect(testLimitReached(9)).toBe(false);
    expect(testLimitReached(10)).toBe(true);
    expect(testLimitReached(11)).toBe(true);
  });
});
