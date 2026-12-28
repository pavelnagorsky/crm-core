import { randomBytes } from 'node:crypto';
import { SecretCipher } from './secret-cipher.js';

describe('SecretCipher', () => {
  const cipher = new SecretCipher(randomBytes(32));

  it('opens a secret only for the row it was written for', () => {
    const stored = cipher.encrypt('123:token', 'bot-a');
    expect(cipher.decrypt(stored, 'bot-a')).toBe('123:token');
    expect(() => cipher.decrypt(stored, 'bot-b')).toThrow();
    expect(() => cipher.decrypt(stored)).toThrow();
  });
});
