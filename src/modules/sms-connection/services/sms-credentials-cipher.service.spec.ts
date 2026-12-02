import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { SmsCredentialsCipher } from './sms-credentials-cipher.service.js';

function cipher(credentialsKey: string | undefined): SmsCredentialsCipher {
  const config = {
    get: () => ({ credentialsKey }),
  } as unknown as ConfigService;
  return new SmsCredentialsCipher(config);
}

describe('SmsCredentialsCipher', () => {
  const key = randomBytes(32).toString('base64');

  it('decrypts what it encrypted, with a new iv every time', () => {
    const subject = cipher(key);
    const first = subject.encrypt('5f4dcc3b5aa765d61d8327deb882cf99');
    const second = subject.encrypt('5f4dcc3b5aa765d61d8327deb882cf99');
    expect(first).not.toBe(second);
    expect(first).not.toContain('5f4dcc3b');
    expect(subject.decrypt(first)).toBe('5f4dcc3b5aa765d61d8327deb882cf99');
    expect(subject.decrypt(second)).toBe('5f4dcc3b5aa765d61d8327deb882cf99');
  });

  it('keeps unicode and fits the column', () => {
    const subject = cipher(key);
    const stored = subject.encrypt('пароль-'.repeat(20));
    expect(stored.length).toBeLessThanOrEqual(500);
    expect(subject.decrypt(stored)).toBe('пароль-'.repeat(20));
  });

  it('fails with another key', () => {
    const stored = cipher(key).encrypt('secret');
    expect(() =>
      cipher(randomBytes(32).toString('hex')).decrypt(stored),
    ).toThrow();
  });

  it('fails on a changed value', () => {
    const subject = cipher(key);
    const bytes = Buffer.from(subject.encrypt('secret'), 'base64');
    bytes[bytes.length - 1] ^= 1;
    expect(() => subject.decrypt(bytes.toString('base64'))).toThrow();
    expect(() => subject.decrypt('c2hvcnQ=')).toThrow('malformed');
  });

  it('does not start without a key', () => {
    expect(() => cipher(undefined)).toThrow('SMS_CREDENTIALS_KEY is required');
  });
});
