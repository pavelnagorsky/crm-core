import { reviewAverage } from './client-review-stats.rules.js';

describe('reviewAverage', () => {
  it('is null without reviews', () => {
    expect(reviewAverage(0, 0)).toBeNull();
  });

  it('keeps one decimal', () => {
    expect(reviewAverage(3, 14)).toBe(4.7);
    expect(reviewAverage(2, 9)).toBe(4.5);
    expect(reviewAverage(1, 5)).toBe(5);
  });

  it('rounds half up', () => {
    // 4.35 and 4.25 are exact decimals here, not binary floats.
    expect(reviewAverage(20, 87)).toBe(4.4);
    expect(reviewAverage(4, 17)).toBe(4.3);
  });
});
