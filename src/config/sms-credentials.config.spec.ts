import { randomBytes } from 'node:crypto';
import { smsCredentialsKey } from './sms-credentials.config.js';

describe('smsCredentialsKey', () => {
  const key = randomBytes(32);

  it.each([
    ['base64', key.toString('base64')],
    ['base64 without padding', key.toString('base64').replace(/=$/, '')],
    ['hex', key.toString('hex')],
    ['hex with spaces around', ` ${key.toString('hex')} `],
  ])('reads %s', (_name, value) => {
    expect(smsCredentialsKey(value).equals(key)).toBe(true);
  });

  it.each([undefined, '', '  '])('requires a key: %j', (value) => {
    expect(() => smsCredentialsKey(value)).toThrow(
      'SMS_CREDENTIALS_KEY is required',
    );
  });

  it.each([
    randomBytes(16).toString('base64'),
    randomBytes(31).toString('hex'),
    'not a key at all',
  ])('rejects %s', (value) => {
    expect(() => smsCredentialsKey(value)).toThrow('must be 32 bytes');
  });
});
