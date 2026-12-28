import { primaryLocation } from './primary-location.js';

describe('primaryLocation', () => {
  const at = (id: string, day: number) => ({
    id,
    createdAt: new Date(Date.UTC(2026, 0, day)),
  });

  it('takes the earliest one', () => {
    expect(primaryLocation([at('b', 3), at('a', 5), at('c', 2)])?.id).toBe('c');
  });

  it('breaks a tie by id', () => {
    expect(primaryLocation([at('b', 1), at('a', 1)])?.id).toBe('a');
  });

  it('gives null without locations', () => {
    expect(primaryLocation([])).toBeNull();
  });
});
