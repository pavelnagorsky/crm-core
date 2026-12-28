import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PHONE_TOKEN_TTL_MS } from '../constants/phone-verification.constants.js';
import { PhoneTokenPayload } from '../interfaces/phone-token-payload.interface.js';
import { PhoneTokenRequest } from '../interfaces/phone-token-request.interface.js';
import { VerifiedPhoneService } from './verified-phone.service.js';

/**
 * Proof in the guest browser that its owner confirmed a phone: `base64url(payload).base64url(hmac)`.
 * A confirmed phone is stored by number, not by browser, so showing anything personal by it
 * needs this token (docs/loyalty-stage1-api.md, section 7).
 *
 * The widget keeps its token on the site of the salon, where any script of that site reads it. So a
 * code typed on the Klendo site opens every brand, and one typed elsewhere only the brand of the widget.
 */
@Injectable()
export class PhoneTokenService {
  private readonly key: Buffer;
  private readonly siteOrigin: string;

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
    this.siteOrigin = new URL(
      config.getOrThrow<IFrontendConfig>('frontend').domain,
    ).origin;
  }

  issue(
    { phone, brandId, origin }: PhoneTokenRequest,
    now = new Date(),
  ): string {
    const payload: PhoneTokenPayload = {
      phone,
      brandId: origin === this.siteOrigin ? null : brandId,
      exp: now.getTime() + PHONE_TOKEN_TTL_MS,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  /** The content of a genuine unexpired token, or null. */
  read(token: string, now = new Date()): PhoneTokenPayload | null {
    const [body, signature, ...rest] = token.split('.');
    if (!body || !signature || rest.length > 0) return null;
    const expected = Buffer.from(this.sign(body), 'base64url');
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const payload = this.parse(body);
    if (!payload || payload.exp <= now.getTime()) return null;
    return payload;
  }

  /**
   * The phone behind the token header, for the data of `brandId`; 401 PHONE_TOKEN_INVALID when the
   * token is missing, forged, expired or of another brand, or the phone is no longer confirmed (data
   * deletion, a year without use).
   */
  resolve(
    token: string | undefined,
    brandId: string,
    now = new Date(),
  ): Promise<string> {
    return this.phoneOf(
      token,
      (payload) => payload.brandId === null || payload.brandId === brandId,
      now,
    );
  }

  /**
   * The phone behind a token of the Klendo site, for «Мои записи» (docs/guest-page-api.md): the page opens visits and
   * their links, so a token any site of a salon can read does not open it, not even for that salon. Else 401 as above.
   */
  resolveOwn(token: string | undefined, now = new Date()): Promise<string> {
    return this.phoneOf(token, ({ brandId }) => brandId === null, now);
  }

  private async phoneOf(
    token: string | undefined,
    opens: (payload: PhoneTokenPayload) => boolean,
    now: Date,
  ): Promise<string> {
    const payload = token ? this.read(token, now) : null;
    if (
      !payload ||
      !opens(payload) ||
      !(await this.verified.isVerified(payload.phone, this.db, now))
    )
      throw new AppException(
        ErrorCode.PHONE_TOKEN_INVALID,
        HttpStatus.UNAUTHORIZED,
      );
    return payload.phone;
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }

  /** Tokens without `brandId` are from before it existed: the guest confirms the phone once more. */
  private parse(body: string): PhoneTokenPayload | null {
    try {
      const value: unknown = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      );
      if (
        typeof value === 'object' &&
        value !== null &&
        'phone' in value &&
        'brandId' in value &&
        'exp' in value &&
        typeof value.phone === 'string' &&
        (value.brandId === null || typeof value.brandId === 'string') &&
        typeof value.exp === 'number'
      )
        return { phone: value.phone, brandId: value.brandId, exp: value.exp };
      return null;
    } catch {
      return null;
    }
  }
}
