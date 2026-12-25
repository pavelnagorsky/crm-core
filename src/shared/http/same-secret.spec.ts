import { sameSecret } from './same-secret.js';

describe('sameSecret', () => {
  it('accepts only the same text', () => {
    expect(sameSecret('secret', 'secret')).toBe(true);
    expect(sameSecret('secres', 'secret')).toBe(false);
    expect(sameSecret('secret2', 'secret')).toBe(false);
    expect(sameSecret('', 'secret')).toBe(false);
    expect(sameSecret(undefined, 'secret')).toBe(false);
    expect(sameSecret(['secret'], 'secret')).toBe(false);
  });
});
