import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/** One-time codes: only their HMAC is stored. */
@Injectable()
export class PhoneCodeService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    this.key = createHmac(
      'sha256',
      config.getOrThrow<string>('jwt.emailTokenSecret'),
    )
      .update('phone-verification:v1')
      .digest();
  }

  generate(): string {
    return randomInt(0, 10_000).toString().padStart(4, '0');
  }

  hash(verificationId: string, code: string): string {
    return createHmac('sha256', this.key)
      .update(`${verificationId}:${code}`)
      .digest('hex');
  }

  matches(verificationId: string, code: string, hash: string): boolean {
    return timingSafeEqual(
      Buffer.from(this.hash(verificationId, code), 'hex'),
      Buffer.from(hash, 'hex'),
    );
  }

  /** One SMS (70 characters). The code goes first: it shows in the notification. */
  text(code: string): string {
    return `${code} - код для онлайн-записи Klendo. Никому его не сообщайте.`;
  }
}
