import { randomBytes } from 'node:crypto';
import { readSecretKey } from './secret-key.js';

describe('readSecretKey', () => {
  const key = randomBytes(32);

  it.each([
    ['base64', key.toString('base64')],
    ['base64 without padding', key.toString('base64').replace(/=$/, '')],
    ['hex', key.toString('hex')],
    ['hex with spaces around', ` ${key.toString('hex')} `],
  ])('reads %s', (_name, value) => {
    expect(readSecretKey('TOKENS_KEY', value).equals(key)).toBe(true);
  });

  it.each([undefined, '', '  '])('requires a key: %j', (value) => {
    expect(() => readSecretKey('TOKENS_KEY', value)).toThrow(
      'TOKENS_KEY is required',
    );
  });

  it.each([
    randomBytes(16).toString('base64'),
    randomBytes(31).toString('hex'),
    'not a key at all',
  ])('rejects %s', (value) => {
    expect(() => readSecretKey('TOKENS_KEY', value)).toThrow(
      'TOKENS_KEY must be 32 bytes',
    );
  });
});
