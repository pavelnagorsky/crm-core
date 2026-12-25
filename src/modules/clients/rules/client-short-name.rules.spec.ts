import { shortClientName, shortFullName } from './client-short-name.rules.js';

describe('shortClientName', () => {
  it('keeps the first name and the initial of the last name', () => {
    expect(shortClientName('Анна', 'козлова')).toBe('Анна К.');
    expect(shortClientName('Анна', '')).toBe('Анна');
    expect(shortClientName(' ', null)).toBeNull();
  });

  it('reads a full name as one string', () => {
    expect(shortFullName(' Анна  Козлова ')).toBe('Анна К.');
    expect(shortFullName(null)).toBeNull();
  });
});
