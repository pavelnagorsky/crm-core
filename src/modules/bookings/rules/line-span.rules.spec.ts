import { lineSpan } from './line-span.rules.js';

const HOUR = 3_600_000;

describe('line span', () => {
  it('spans the service without the buffer', () => {
    const startAt = new Date('2026-12-16T18:00:00Z');
    expect(lineSpan({ startAt, serviceDuration: 120 })).toEqual({
      startMs: startAt.getTime(),
      endMs: startAt.getTime() + 2 * HOUR,
    });
  });
});
