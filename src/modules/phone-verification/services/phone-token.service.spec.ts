import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PHONE_TOKEN_TTL_MS } from '../constants/phone-verification.constants.js';
import { PhoneTokenService } from './phone-token.service.js';

const now = new Date('2026-12-03T10:00:00.000Z');
const phone = '+375291112233';

function createService(options: { secret?: string; verified?: boolean } = {}) {
  const verified = {
    isVerified: vi.fn().mockResolvedValue(options.verified ?? true),
  };
  const service = new PhoneTokenService(
    new ConfigService({
      jwt: { emailTokenSecret: options.secret ?? 'test-email-secret' },
    }),
    {} as never,
    verified as never,
  );
  return { service, verified };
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
  it('reads back the phone of a token it issued', () => {
    const { service } = createService();

    expect(service.read(service.issue(phone, now), now)).toBe(phone);
  });

  it('lives 90 days, then the token is no longer read', () => {
    const { service } = createService();
    const token = service.issue(phone, now);

    expect(
      service.read(token, new Date(now.getTime() + PHONE_TOKEN_TTL_MS - 1)),
    ).toBe(phone);
    expect(
      service.read(token, new Date(now.getTime() + PHONE_TOKEN_TTL_MS)),
    ).toBeNull();
  });

  it('is signed with a key derived from the email token secret, so another secret rejects it', () => {
    const token = createService({ secret: 'one' }).service.issue(phone, now);

    expect(createService({ secret: 'one' }).service.read(token, now)).toBe(
      phone,
    );
    expect(
      createService({ secret: 'two' }).service.read(token, now),
    ).toBeNull();
  });

  it('rejects a token whose phone was swapped for another one', () => {
    const { service } = createService();
    const [, signature] = service.issue(phone, now).split('.');
    const forged = Buffer.from(
      JSON.stringify({ phone: '+375299999999', exp: now.getTime() + 1e9 }),
    ).toString('base64url');

    expect(service.read(`${forged}.${signature}`, now)).toBeNull();
  });

  it('rejects a token with a prolonged expiry', () => {
    const { service } = createService();
    const [body, signature] = service.issue(phone, now).split('.');
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as { phone: string; exp: number };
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
      JSON.stringify({ phone: 1, exp: 'soon' }),
    ).toString('base64url');
    const signature = service.issue(phone, now).split('.')[1];

    expect(service.read(`${body}.${signature}`, now)).toBeNull();
  });

  describe('resolve', () => {
    it('gives the phone of a valid token whose phone is still confirmed', async () => {
      const { service, verified } = createService();

      await expect(
        service.resolve(service.issue(phone, now), now),
      ).resolves.toBe(phone);
      expect(verified.isVerified).toHaveBeenCalledWith(
        phone,
        expect.anything(),
        now,
      );
    });

    it('answers 401 PHONE_TOKEN_INVALID without a token', async () => {
      const { service } = createService();

      const error = await rejection(service.resolve(undefined, now));

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
      expect(error.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
    });

    it('answers 401 for a forged token', async () => {
      const { service } = createService();

      const error = await rejection(service.resolve('forged.token', now));

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });

    it('answers 401 for an expired token', async () => {
      const { service } = createService();
      const token = service.issue(phone, now);

      const error = await rejection(
        service.resolve(token, new Date(now.getTime() + PHONE_TOKEN_TTL_MS)),
      );

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });

    it('answers 401 when the phone is no longer confirmed (data deleted, a year unused)', async () => {
      const { service } = createService({ verified: false });

      const error = await rejection(
        service.resolve(service.issue(phone, now), now),
      );

      expect(error.errorCode).toBe('PHONE_TOKEN_INVALID');
    });
  });
});
