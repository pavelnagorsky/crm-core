import { after, NOON } from '../testing/fixtures.js';
import { leftSince } from './words-left.js';

describe('leftSince', () => {
  it('the first text of the wait, written a moment before it', () => {
    const first = new Date(NOON.getTime() - 300);
    expect(leftSince([after(-20), first, after(3)], NOON)).toEqual(first);
  });

  it('an earlier text when nothing was written after the call', () => {
    expect(leftSince([after(-20), after(-2)], NOON)).toEqual(after(-2));
  });

  it('nothing was written', () => {
    expect(leftSince([], NOON)).toBeNull();
  });
});
