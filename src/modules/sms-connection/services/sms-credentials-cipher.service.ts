import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ISmsConnectionsConfig } from '../../../config/interfaces/sms-connections-config.interface.js';
import { smsCredentialsKey } from '../../../config/sms-credentials.config.js';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Secrets of SMS connections at rest: base64(iv | tag | data), AES-256-GCM with SMS_CREDENTIALS_KEY. */
@Injectable()
export class SmsCredentialsCipher {
  private readonly key: Buffer;

  /** Throws without a valid key, so the app does not start. */
  constructor(config: ConfigService) {
    this.key = smsCredentialsKey(
      config.get<ISmsConnectionsConfig>('smsConnections')?.credentialsKey,
    );
  }

  encrypt(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }

  /** Throws when the value was encrypted with another key or changed. */
  decrypt(stored: string): string {
    const bytes = Buffer.from(stored, 'base64');
    if (bytes.length < IV_BYTES + TAG_BYTES)
      throw new Error('SMS secret is malformed');
    const decipher = createDecipheriv(
      ALGORITHM,
      this.key,
      bytes.subarray(0, IV_BYTES),
    );
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  }
}
