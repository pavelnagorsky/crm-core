import { randomBytes } from 'node:crypto';
import { SavedCardCipher } from './saved-card-cipher.service.js';

const make = (key: string | undefined, keepsCards: boolean) =>
  new SavedCardCipher(
    { get: () => ({ key }) } as never,
    { keepCards: () => keepsCards } as never,
  );
const KEY = randomBytes(32).toString('hex');

describe('SavedCardCipher', () => {
  it('opens a token only in the row it was written for', () => {
    const cipher = make(KEY, true);
    const stored = cipher.encrypt('token-1', 'card-1');
    expect(stored).not.toContain('token-1');
    expect(cipher.decrypt(stored, 'card-1')).toBe('token-1');
    expect(() => cipher.decrypt(stored, 'card-2')).toThrow();
  });

  it('the app does not start without a key when cards are kept, and needs none when they are not', () => {
    expect(() => make(undefined, true)).toThrow(/SAVED_CARDS_KEY/);
    expect(() => make('short', true)).toThrow(/SAVED_CARDS_KEY/);
    expect(() => make(undefined, false)).not.toThrow();
  });
});
