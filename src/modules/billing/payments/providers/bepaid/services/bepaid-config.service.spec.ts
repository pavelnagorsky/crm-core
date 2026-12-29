import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { BepaidConfig } from './bepaid-config.service.js';

const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const bare = publicKey
  .export({ type: 'spki', format: 'der' })
  .toString('base64');

const KEYS = {
  BEPAID_SHOP_ID: '1',
  BEPAID_SECRET_KEY: 'secret',
  BEPAID_PUBLIC_KEY: bare,
  BEPAID_TEST_MODE: 'true',
};
const read = (values: Record<string, string>) =>
  new BepaidConfig({
    get: (name: string) => values[name],
  } as unknown as ConfigService).values;

describe('BepaidConfig', () => {
  it('is off without keys', () => {
    expect(read({})).toBeNull();
  });

  it.each(Object.keys(KEYS))('does not start without %s', (name) => {
    expect(() => read({ ...KEYS, [name]: '' })).toThrow(name);
  });

  it.each([
    ['bare', bare],
    ['with headers', pem],
    ['in one line', pem.split('\n').join('\\n')],
  ])('reads a public key %s', (_, value) => {
    expect(
      read({ ...KEYS, BEPAID_PUBLIC_KEY: value })?.publicKey.equals(publicKey),
    ).toBe(true);
  });

  it('does not quote a broken key', () => {
    expect(() => read({ ...KEYS, BEPAID_PUBLIC_KEY: 'broken' })).toThrow(
      'BEPAID_PUBLIC_KEY is not a public key',
    );
  });

  it('knows only two test modes', () => {
    expect(() => read({ ...KEYS, BEPAID_TEST_MODE: 'yes' })).toThrow();
  });
});
