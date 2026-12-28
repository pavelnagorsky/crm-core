import { minsk, TZ } from '../testing/subscription.fixtures.js';
import { previousPeriod } from './previous-period.rules.js';

describe('previousPeriod', () => {
  it.each([
    ['2026-03-01', '2026-04-01', '2026-02-01'],
    ['2026-01-01', '2026-02-01', '2025-12-01'],
    ['2026-04-01', '2026-07-01', '2026-01-01'],
    ['2026-01-01', '2027-01-01', '2025-01-01'],
    // Not whole months: the same length.
    ['2026-03-10', '2026-03-17', '2026-03-03'],
    ['2026-03-01', '2026-03-11', '2026-02-19'],
  ])('%s - %s: from %s', (from, to, previous) => {
    expect(previousPeriod(minsk(from), minsk(to), TZ)).toEqual({
      from: minsk(previous),
      to: minsk(from),
    });
  });
});
