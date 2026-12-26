import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Secrets at rest: base64(iv | tag | data), AES-256-GCM. `owner` binds a secret to its row, so it cannot be moved to another. */
export class SecretCipher {
  constructor(private readonly key: Buffer) {}

  encrypt(plain: string, owner?: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    if (owner !== undefined) cipher.setAAD(Buffer.from(owner, 'utf8'));
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }

  /** Throws when the value was encrypted with another key, for another owner, or changed. */
  decrypt(stored: string, owner?: string): string {
    const bytes = Buffer.from(stored, 'base64');
    if (bytes.length < IV_BYTES + TAG_BYTES)
      throw new Error('secret is malformed');
    const decipher = createDecipheriv(
      ALGORITHM,
      this.key,
      bytes.subarray(0, IV_BYTES),
    );
    if (owner !== undefined) decipher.setAAD(Buffer.from(owner, 'utf8'));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  }
}
