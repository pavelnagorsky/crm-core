import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PHONE_TOKEN_TTL_MS } from '../constants/phone-verification.constants.js';
import { PhoneTokenPayload } from '../interfaces/phone-token-payload.interface.js';
import { VerifiedPhoneService } from './verified-phone.service.js';

/**
 * Proof in the guest browser that its owner confirmed a phone: `base64url(payload).base64url(hmac)`.
 * A confirmed phone is stored by number, not by browser, so showing anything personal by it
 * needs this token (docs/loyalty-stage1-api.md, section 7).
 */
@Injectable()
export class PhoneTokenService {
  private readonly key: Buffer;

  constructor(
    config: ConfigService,
    private readonly db: DatabaseService,
    private readonly verified: VerifiedPhoneService,
  ) {
    this.key = createHmac(
      'sha256',
      config.getOrThrow<string>('jwt.emailTokenSecret'),
    )
      .update('phone-token:v1')
      .digest();
  }

  issue(phone: string, now = new Date()): string {
    const payload: PhoneTokenPayload = {
      phone,
      exp: now.getTime() + PHONE_TOKEN_TTL_MS,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  /** The phone of a genuine unexpired token, or null. */
  read(token: string, now = new Date()): string | null {
    const [body, signature, ...rest] = token.split('.');
    if (!body || !signature || rest.length > 0) return null;
    const expected = Buffer.from(this.sign(body), 'base64url');
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const payload = this.parse(body);
    if (!payload || payload.exp <= now.getTime()) return null;
    return payload.phone;
  }

  /**
   * The phone behind the token header; 401 PHONE_TOKEN_INVALID when it is missing, forged,
   * expired, or the phone is no longer confirmed (data deletion, a year without use).
   */
  async resolve(token: string | undefined, now = new Date()): Promise<string> {
    const phone = token ? this.read(token, now) : null;
    if (!phone || !(await this.verified.isVerified(phone, this.db, now)))
      throw new AppException(
        ErrorCode.PHONE_TOKEN_INVALID,
        HttpStatus.UNAUTHORIZED,
      );
    return phone;
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }

  private parse(body: string): PhoneTokenPayload | null {
    try {
      const value: unknown = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      );
      if (
        typeof value === 'object' &&
        value !== null &&
        'phone' in value &&
        'exp' in value &&
        typeof value.phone === 'string' &&
        typeof value.exp === 'number'
      )
        return { phone: value.phone, exp: value.exp };
      return null;
    } catch {
      return null;
    }
  }
}
