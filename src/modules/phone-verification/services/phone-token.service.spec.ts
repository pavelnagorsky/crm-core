import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PHONE_TOKEN_TTL_MS } from '../constants/phone-verification.constants.js';
import { PhoneTokenService } from './phone-token.service.js';

const now = new Date('2026-12-03T10:00:00.000Z');
const phone = '+375291112233';
const site = 'https://klendo.by';
/** The code was typed on the Klendo site. */
const onSite = { phone, brandId: 'b1', origin: site };
/** The code was typed in the widget of the brand. */
const inWidget = { phone, brandId: 'b1', origin: 'https://salon-one.by' };
const everyBrand = {
  phone,
  brandId: null,
  exp: now.getTime() + PHONE_TOKEN_TTL_MS,
};

function createService(options: { secret?: string; verified?: boolean } = {}) {
  const verified = {
    isVerified: vi.fn().mockResolvedValue(options.verified ?? true),
  };
  const service = new PhoneTokenService(
    new ConfigService({
      jwt: { emailTokenSecret: options.secret ?? 'test-email-secret' },
      // A trailing slash in the setting must not turn every guest into a guest of a widget.
      frontend: { domain: `${site}/` },
    }),
    {} as never,
    verified as never,
  );
  return { service, verified };
}

/** The signature the service gives to a body, to check what it does with a genuine one. */
function signed(body: string): string {
  const key = createHmac('sha256', 'test-email-secret')
    .update('phone-token:v1')
    .digest();
  return createHmac('sha256', key).update(body).digest('base64url');
}

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('PhoneTokenService', () => {
  it('reads back what it issued', () => {
    const { service } = createService();

    expect(service.read(service.issue(onSite, now), now)).toEqual(everyBrand);
  });

  it('lives 90 days, then the token is no longer read', () => {
    const { service } = createService();
    const token = service.issue(onSite, now);

    expect(
      service.read(token, new Date(now.getTime() + PHONE_TOKEN_TTL_MS - 1)),
    ).toEqual(everyBrand);
    expect(
      service.read(token, new Date(now.getTime() + PHONE_TOKEN_TTL_MS)),
    ).toBeNull();
  });

  it('is signed with a key derived from the email token secret, so another secret rejects it', () => {
    const token = createService({ secret: 'one' }).service.issue(onSite, now);

    expect(createService({ secret: 'one' }).service.read(token, now)).toEqual(
      everyBrand,
    );
    expect(
      createService({ secret: 'two' }).service.read(token, now),
    ).toBeNull();
  });

  it('rejects a token whose phone was swapped for another one', () => {
    const { service } = createService();
    const [, signature] = service.issue(onSite, now).split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...everyBrand, phone: '+375299999999' }),
    ).toString('base64url');

    expect(service.read(`${forged}.${signature}`, now)).toBeNull();
  });

  it('rejects a token with a prolonged expiry', () => {
    const { service } = createService();
    const [body, signature] = service.issue(onSite, now).split('.');
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as { exp: number };
    const prolonged = Buffer.from(
      JSON.stringify({ ...payload, exp: payload.exp + 1e10 }),
    ).toString('base64url');

    expect(service.read(`${prolonged}.${signature}`, now)).toBeNull();
  });

  it.each(['', 'abc', 'a.b.c', '.', 'e30.', '.sig'])(
    'rejects the malformed token %j',
    (token) => {
      const { service } = createService();

      expect(service.read(token, now)).toBeNull();
    },
  );

  it('rejects a signed token that is not a phone payload', () => {
    const { service } = createService();
    const body = Buffer.from(
      JSON.stringify({ phone: 1, brandId: 2, exp: 'soon' }),
    ).toString('base64url');

    expect(service.read(`${body}.${signed(body)}`, now)).toBeNull();
  });

  it('rejects a genuine token from before the brand was in it', () => {
    const { service } = createService();
    const body = Buffer.from(
      JSON.stringify({ phone, exp: everyBrand.exp }),
    ).toString('base64url');

    expect(service.read(`${body}.${signed(body)}`, now)).toBeNull();
  });

  it('rejects a widget token rewritten to open every brand', () => {
    const { service } = createService();
    const [, signature] = service.issue(inWidget, now).split('.');
    const forged = Buffer.from(JSON.stringify(everyBrand)).toString(
      'base64url',
    );

    expect(service.read(`${forged}.${signature}`, now)).toBeNull();
  });

  it('opens every brand after a code typed on the Klendo site', async () => {
    const { service } = createService();
    const token = service.issue(onSite, now);

    await expect(service.resolve(token, 'b1', now)).resolves.toBe(phone);
    await expect(service.resolve(token, 'b2', now)).resolves.toBe(phone);
  });

  it.each([
    ['the site of a salon', 'https://salon-one.by'],
    ['a site that only looks like Klendo', 'https://klendo.by.salon-one.by'],
    ['Klendo without https', 'http://klendo.by'],
    ['a sandboxed frame', 'null'],
    ['a request without Origin', undefined],
  ])(
    'opens only the brand of the widget after a code from %s',
    async (_, origin) => {
      const { service } = createService();
      const token = service.issue({ phone, brandId: 'b1', origin }, now);

      await expect(service.resolve(token, 'b1', now)).resolves.toBe(phone);
      const error = await rejection(service.resolve(token, 'b2', now));
      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
      expect(error.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    },
  );

  describe('resolveOwn', () => {
    it('opens «Мои записи» after a code typed on the Klendo site', async () => {
      const { service } = createService();

      await expect(
        service.resolveOwn(service.issue(onSite, now), now),
      ).resolves.toBe(phone);
    });

    it.each([
      ['of a widget', (s: PhoneTokenService) => s.issue(inWidget, now), true],
      ['missing', () => undefined, true],
      [
        'expired',
        (s: PhoneTokenService) =>
          s.issue(onSite, new Date(now.getTime() - PHONE_TOKEN_TTL_MS)),
        true,
      ],
      [
        'of a phone no longer confirmed',
        (s: PhoneTokenService) => s.issue(onSite, now),
        false,
      ],
    ])('answers 401 for a token %s', async (_, tokenOf, verified) => {
      const { service } = createService({ verified });

      const error = await rejection(service.resolveOwn(tokenOf(service), now));

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });
  });

  describe('resolve', () => {
    it('gives the phone of a valid token whose phone is still confirmed', async () => {
      const { service, verified } = createService();

      await expect(
        service.resolve(service.issue(onSite, now), 'b1', now),
      ).resolves.toBe(phone);
      expect(verified.isVerified).toHaveBeenCalledWith(
        phone,
        expect.anything(),
        now,
      );
    });

    it('answers 401 PHONE_TOKEN_INVALID without a token', async () => {
      const { service } = createService();

      const error = await rejection(service.resolve(undefined, 'b1', now));

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
      expect(error.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('answers 401 for a forged token', async () => {
      const { service } = createService();

      const error = await rejection(service.resolve('forged.token', 'b1', now));

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });

    it('answers 401 for an expired token', async () => {
      const { service } = createService();
      const token = service.issue(onSite, now);

      const error = await rejection(
        service.resolve(
          token,
          'b1',
          new Date(now.getTime() + PHONE_TOKEN_TTL_MS),
        ),
      );

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });

    it('answers 401 when the phone is no longer confirmed (data deleted, a year unused)', async () => {
      const { service } = createService({ verified: false });

      const error = await rejection(
        service.resolve(service.issue(onSite, now), 'b1', now),
      );

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });
  });
});
