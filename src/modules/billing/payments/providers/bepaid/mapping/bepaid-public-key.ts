import { createPublicKey, KeyObject } from 'node:crypto';

const HEADER = '-----BEGIN PUBLIC KEY-----';

/** The cabinet of bePaid shows bare base64; a PEM with headers is fine too. */
export function parseBepaidPublicKey(value: string): KeyObject {
  const text = value.split('\\n').join('\n').trim();
  return text.startsWith(HEADER)
    ? createPublicKey(text)
    : createPublicKey({
        key: Buffer.from(text, 'base64'),
        format: 'der',
        type: 'spki',
      });
}
