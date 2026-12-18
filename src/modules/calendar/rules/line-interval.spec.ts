import { lineInterval } from './line-interval.js';

const HOUR = 3_600_000;

describe('line interval', () => {
  it('cuts the buffer at the end of the shift', () => {
    expect(lineInterval(22 * HOUR, 120, 10, 24 * HOUR)).toEqual({
      startMs: 22 * HOUR,
      serviceEndMs: 24 * HOUR,
      endMs: 24 * HOUR,
    });
    expect(lineInterval(18 * HOUR, 120, 10, 24 * HOUR).endMs).toBe(
      20 * HOUR + 600_000,
    );
    expect(lineInterval(21 * HOUR + 1_800_000, 120, 60, 24 * HOUR).endMs).toBe(
      24 * HOUR,
    );
  });

  it('keeps the whole buffer without a shift bound', () => {
    expect(lineInterval(22 * HOUR, 120, 10, null).endMs).toBe(
      24 * HOUR + 600_000,
    );
  });
});
