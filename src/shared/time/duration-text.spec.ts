import { durationText } from './duration-text.js';

describe('durationText', () => {
  it('reads minutes, whole hours and both', () => {
    expect(durationText(45)).toBe('45 мин');
    expect(durationText(120)).toBe('2 ч');
    expect(durationText(150)).toBe('2 ч 30 мин');
  });
});
