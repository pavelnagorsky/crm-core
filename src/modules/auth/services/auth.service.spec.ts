import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User, UserRole } from '@prisma/client';
import { hash } from 'bcrypt';
import { createHash } from 'crypto';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { PermissionCalculator } from '../../access/calculators/permission.calculator.js';
import { AccessService } from '../../access/services/access.service.js';
import { UserService } from '../../user/services/user.service.js';
import { OAuthResponseDto } from '../dto/oauth-response.dto.js';
import { OAuthProviderEnum } from '../enums/oauth-provider.enum.js';
import { AuthService } from './auth.service.js';

const user = {
  id: 'user-1',
  role: UserRole.USER,
  firstName: 'Anna',
  lastName: 'Ivanova',
  phone: null,
  email: 'anna@example.com',
  passwordHash: null,
  phoneVerifiedAt: null,
  emailVerifiedAt: new Date(),
  isMarketingEmailsEnabled: true,
  createdAt: new Date(),
  updatedAt: new Date(),
} as User;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('AuthService refresh token storage', () => {
  const db = {
    brandMembership: { findMany: vi.fn().mockResolvedValue([]) },
    locationMembership: { findMany: vi.fn().mockResolvedValue([]) },
    location: { findMany: vi.fn().mockResolvedValue([]) },
    brandPermissionOverride: { findMany: vi.fn().mockResolvedValue([]) },
    locationPermissionOverride: { findMany: vi.fn().mockResolvedValue([]) },
    refreshToken: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) =>
    run(db),
  );
  const users = {
    create: vi.fn(),
    findByEmail: vi.fn().mockResolvedValue(user),
    findById: vi.fn().mockResolvedValue(user),
    findLocked: vi.fn().mockResolvedValue(user),
    markSeen: vi.fn().mockResolvedValue(undefined),
    confirmEmailByProvider: vi.fn().mockResolvedValue(true),
  };
  const signIns = { record: vi.fn().mockResolvedValue(undefined) };
  const jwt = {
    signAsync: vi.fn(
      async (payload: Record<string, unknown>, options: { secret: string }) =>
        options.secret === 'refresh-secret'
          ? `refresh-${String(payload.jti)}`
          : 'access-token',
    ),
  };
  const config = {
    get: vi.fn((key: string) =>
      key === 'jwt'
        ? {
            accessTokenSecret: 'access-secret',
            refreshTokenSecret: 'refresh-secret',
          }
        : undefined,
    ),
  };
  const service = new AuthService(
    testDb(db),
    users as unknown as UserService,
    jwt as unknown as JwtService,
    { sendSecret: vi.fn() } as unknown as NotificationsService,
    config as unknown as ConfigService,
    new AccessService(
      testDb(db),
      new PermissionCalculator(),
      {} as never,
      {} as never,
      {} as never,
    ),
    {} as never,
    signIns as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    db.refreshToken.findMany.mockResolvedValue([]);
    db.refreshToken.deleteMany.mockResolvedValue({ count: 0 });
    db.brandMembership.findMany.mockResolvedValue([]);
    db.locationMembership.findMany.mockResolvedValue([]);
    db.location.findMany.mockResolvedValue([]);
  });

  describe.each(Object.values(OAuthProviderEnum))(
    '%s OAuth email',
    (providerType) => {
      it.each([undefined, null, '', '   ', 'invalid', 123, true, [], {}])(
        'rejects an absent or invalid email: %j',
        async (email) => {
          const dto = new OAuthResponseDto({
            providerId: 'provider-user',
            providerType,
          });
          Object.assign(dto, { email });

          await expect(service.handleOAuth(dto, 'browser')).rejects.toThrow(
            UnauthorizedException,
          );

          expect(users.findByEmail).not.toHaveBeenCalled();
          expect(users.create).not.toHaveBeenCalled();
          expect(jwt.signAsync).not.toHaveBeenCalled();
          expect(db.refreshToken.create).not.toHaveBeenCalled();
        },
      );
    },
  );

  it.each([
    [OAuthProviderEnum.Google, 'GOOGLE'],
    [OAuthProviderEnum.VK, 'VK'],
    [OAuthProviderEnum.Yandex, 'YANDEX'],
  ])(
    'keeps the method of a new %s account and of its sign-in',
    async (providerType, method) => {
      users.findByEmail.mockResolvedValueOnce(null);
      users.create.mockResolvedValueOnce(user);

      const result = await service.handleOAuth(
        { email: user.email!, providerType } as never,
        'browser',
      );

      expect(result.isNewUser).toBe(true);
      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({ signUpMethod: method }),
      );
      expect(signIns.record).toHaveBeenCalledExactlyOnceWith(
        user.id,
        method,
        'browser',
      );
    },
  );

  it('tells a One Tap registration from the button, but not in the sign-ins', async () => {
    users.findByEmail.mockResolvedValueOnce(null);
    users.create.mockResolvedValueOnce(user);

    await service.handleOAuth(
      {
        email: user.email!,
        providerType: OAuthProviderEnum.Google,
        signUpMethod: 'GOOGLE_ONE_TAP',
      } as never,
      'browser',
    );

    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({ signUpMethod: 'GOOGLE_ONE_TAP' }),
    );
    expect(signIns.record).toHaveBeenCalledExactlyOnceWith(
      user.id,
      'GOOGLE',
      'browser',
    );
  });

  it('counts a refresh as a visit, not as a sign-in', async () => {
    db.refreshToken.deleteMany.mockResolvedValueOnce({ count: 1 });

    await service.refresh(user.id, 'token', 'browser');

    expect(users.markSeen).toHaveBeenCalledExactlyOnceWith(user.id);
    expect(signIns.record).not.toHaveBeenCalled();
  });

  it('stores only a SHA-256 hash and gives every refresh JWT a jti', async () => {
    const tokens = await service.handleOAuth(
      {
        email: user.email!,
        providerType: 'GOOGLE',
      } as never,
      'browser',
    );

    const refreshSignCall = jwt.signAsync.mock.calls.find(
      ([, options]) => options.secret === 'refresh-secret',
    );
    expect(refreshSignCall?.[0]).toEqual({
      sub: user.id,
      jti: expect.any(String),
    });
    expect(db.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: user.id,
        tokenHash: sha256(tokens.refreshToken),
        userAgent: 'browser',
      }),
    });
    expect(db.refreshToken.create.mock.calls[0][0].data).not.toHaveProperty(
      'token',
    );
  });

  it('reports isNewUser only when the OAuth sign-in created the account', async () => {
    const dto = { email: user.email!, providerType: 'GOOGLE' } as never;

    await expect(service.handleOAuth(dto, 'browser')).resolves.toMatchObject({
      isNewUser: false,
    });
    expect(users.create).not.toHaveBeenCalled();

    users.findByEmail.mockResolvedValueOnce(null);
    users.create.mockResolvedValueOnce(user);
    await expect(service.handleOAuth(dto, 'browser')).resolves.toMatchObject({
      isNewUser: true,
    });
    expect(users.create).toHaveBeenCalledOnce();
  });

  it.each([
    [null, 'PASSWORD_NOT_SET'],
    ['hash', 'EMAIL_ALREADY_IN_USE'],
  ])(
    'rejects registration on a taken email with passwordHash=%s as %s',
    async (passwordHash, errorCode) => {
      users.findByEmail.mockResolvedValueOnce({ ...user, passwordHash });
      await expect(
        service.register({
          email: user.email!,
          password: 'Password123',
          firstName: 'Anna',
          lastName: 'Ivanova',
        } as never),
      ).rejects.toMatchObject({ errorCode });
      expect(users.create).not.toHaveBeenCalled();
    },
  );

  it('signs in to the account a parallel first OAuth sign-in created', async () => {
    users.findByEmail.mockResolvedValueOnce(null).mockResolvedValueOnce(user);
    users.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(
      service.handleOAuth(
        { email: user.email!, providerType: 'GOOGLE' } as never,
        'browser',
      ),
    ).resolves.toMatchObject({ isNewUser: false });
    expect(db.refreshToken.create).toHaveBeenCalledOnce();
  });

  it('finds and creates OAuth accounts by the lowercased email', async () => {
    users.findByEmail.mockResolvedValueOnce(null);
    users.create.mockResolvedValueOnce(user);
    await service.handleOAuth(
      {
        email: 'Anna@Example.COM',
        providerType: 'GOOGLE',
        firstName: 'Anna',
        lastName: 'Volkova',
      } as never,
      'browser',
    );
    expect(users.findByEmail).toHaveBeenCalledWith('anna@example.com');
    expect(users.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'anna@example.com',
        firstName: 'Anna',
        lastName: 'Volkova',
      }),
    );
  });

  it('signs in to an account with a confirmed email without touching it', async () => {
    await service.handleOAuth(
      { email: user.email!, providerType: 'GOOGLE' } as never,
      'browser',
    );
    expect(users.confirmEmailByProvider).not.toHaveBeenCalled();
    expect(users.create).not.toHaveBeenCalled();
  });

  it('confirms the email of an unconfirmed account and signs in to it', async () => {
    users.findByEmail.mockResolvedValueOnce({
      ...user,
      emailVerifiedAt: null,
      passwordHash: 'hash',
    });
    await expect(
      service.handleOAuth(
        { email: user.email!, providerType: 'GOOGLE' } as never,
        'browser',
      ),
    ).resolves.toMatchObject({ isNewUser: false });
    expect(users.confirmEmailByProvider).toHaveBeenCalledWith(user.id);
    expect(users.create).not.toHaveBeenCalled();
    expect(db.refreshToken.create).toHaveBeenCalledOnce();
  });

  it('signs only the identity into the access JWT, without permissions or memberships', async () => {
    await service.handleOAuth(
      { email: user.email!, providerType: 'GOOGLE' } as never,
      'browser',
    );
    const call = jwt.signAsync.mock.calls.find(
      ([, options]) => options.secret === 'access-secret',
    );
    expect(Object.keys(call![0]).sort()).toEqual(
      ['firstName', 'lastName', 'role', 'sub'].sort(),
    );
    expect(call![0]).toEqual({
      sub: user.id,
      role: user.role,
      firstName: user.firstName,
      lastName: user.lastName,
    });
  });

  it('issues a cabinet access token of the same identity for the given seconds', async () => {
    await expect(service.issueShortAccessToken(user.id, 60)).resolves.toBe(
      'access-token',
    );
    expect(jwt.signAsync).toHaveBeenCalledWith(
      {
        sub: user.id,
        role: user.role,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      { secret: 'access-secret', expiresIn: 60 },
    );
  });

  it('hashes the cookie value when logging out', async () => {
    await service.logout(user.id, 'raw-refresh-token');

    expect(db.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: user.id,
        tokenHash: sha256('raw-refresh-token'),
      },
    });
  });

  it.each(['oauth', 'refresh'])(
    'signs the current platform role without a permission claim on %s',
    async (method) => {
      const admin = { ...user, role: UserRole.ADMIN };
      if (method === 'refresh') {
        users.findLocked.mockResolvedValueOnce(admin);
        db.refreshToken.deleteMany.mockResolvedValueOnce({ count: 1 });
        await service.refresh(user.id, 'old-refresh-token', 'browser');
      } else {
        users.findByEmail.mockResolvedValueOnce(admin);
        await service.handleOAuth(
          { email: user.email!, providerType: 'GOOGLE' } as never,
          'browser',
        );
      }
      const call = jwt.signAsync.mock.calls.find(
        ([, options]) => options.secret === 'access-secret',
      );
      expect(call![0]).toEqual({
        sub: user.id,
        role: UserRole.ADMIN,
        firstName: user.firstName,
        lastName: user.lastName,
      });
    },
  );

  it('atomically consumes a valid token before rotating it', async () => {
    db.refreshToken.deleteMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });

    await service.refresh(user.id, 'old-refresh-token', 'browser');

    expect(db.refreshToken.deleteMany.mock.calls[0][0]).toEqual({
      where: {
        userId: user.id,
        tokenHash: sha256('old-refresh-token'),
        expiryDate: { gt: expect.any(Date) },
      },
    });
    // The person is locked before the token is taken: the end of all sessions waits for this one.
    expect(users.findLocked).toHaveBeenCalledWith(user.id);
    expect(users.findLocked.mock.invocationCallOrder[0]).toBeLessThan(
      db.refreshToken.deleteMany.mock.invocationCallOrder[0],
    );
    expect(db.refreshToken.create).toHaveBeenCalledOnce();
  });

  it('rejects an unknown, expired, or already consumed token', async () => {
    await expect(
      service.refresh(user.id, 'invalid-refresh-token', null),
    ).rejects.toMatchObject({ errorCode: 'UNAUTHORIZED' });

    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('opens no session with a password changed while it was checked', async () => {
    const passwordHash = await hash('OldPassword1', 4);
    users.findByEmail.mockResolvedValueOnce({ ...user, passwordHash });
    users.findLocked.mockResolvedValueOnce({ ...user, passwordHash: 'new' });
    await expect(
      service.login({ email: user.email!, password: 'OldPassword1' }, null),
    ).rejects.toMatchObject({ status: 401 });
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });
});

describe('AuthService email confirmation', () => {
  function setup() {
    const confirmedUser = { ...user };
    const tx = {
      user: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue(confirmedUser),
      },
      refreshToken: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        deleteMany: vi.fn(),
      },
    };
    const db = {
      $transaction: vi.fn(async (run: (value: typeof tx) => unknown) =>
        run(tx),
      ),
    };
    const users = new UserService(testDb(db));
    const access = {
      resolvePermissions: vi.fn().mockResolvedValue({
        brandMemberships: [],
        locationMemberships: [],
        permissions: {},
      }),
    };
    const jwt = new JwtService();
    const config = {
      get: vi.fn().mockReturnValue({
        accessTokenSecret: 'access-secret',
        refreshTokenSecret: 'refresh-secret',
      }),
    };
    const signIns = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new AuthService(
      testDb(db),
      users,
      jwt,
      {} as never,
      config as never,
      access as never,
      {} as never,
      signIns as never,
    );
    return { service, db, tx, jwt, access, signIns };
  }

  it('confirms the user and saves a session in the same transaction', async () => {
    const { service, db, tx, jwt, access } = setup();

    const tokens = await service.confirmEmail(user.id, 'browser');

    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: user.id, emailVerifiedAt: null },
      data: { emailVerifiedAt: expect.any(Date) },
    });
    // The access token carries no access: nothing is read from the access service while issuing it.
    expect(access.resolvePermissions).not.toHaveBeenCalled();
    const accessPayload = jwt.verify(tokens.accessToken, {
      secret: 'access-secret',
    });
    expect(accessPayload).toMatchObject({ sub: user.id, role: user.role });
    expect(accessPayload).not.toHaveProperty('permissions');
    expect(accessPayload).not.toHaveProperty('brandMemberships');
    expect(
      jwt.verify(tokens.refreshToken, { secret: 'refresh-secret' }),
    ).toMatchObject({
      sub: user.id,
      jti: expect.any(String),
    });
    expect(tx.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: user.id,
        tokenHash: sha256(tokens.refreshToken),
        userAgent: 'browser',
      }),
    });
  });

  it('rejects an already confirmed user with a distinct code and no session', async () => {
    const { service, tx, access } = setup();
    tx.user.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.confirmEmail(user.id, null)).rejects.toMatchObject({
      errorCode: 'EMAIL_ALREADY_CONFIRMED',
    });

    expect(access.resolvePermissions).not.toHaveBeenCalled();
    expect(tx.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rejects a missing user without issuing a session', async () => {
    const { service, tx, access } = setup();
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    tx.user.findUnique.mockResolvedValue(null);

    await expect(service.confirmEmail(user.id, null)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(access.resolvePermissions).not.toHaveBeenCalled();
    expect(tx.refreshToken.create).not.toHaveBeenCalled();
  });

  it('issues only one session when concurrent confirmations compete for the same user', async () => {
    const { service, tx } = setup();
    tx.user.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });

    const results = await Promise.allSettled([
      service.confirmEmail(user.id, 'browser-1'),
      service.confirmEmail(user.id, 'browser-2'),
    ]);

    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(results[1]).toMatchObject({
      reason: { errorCode: 'EMAIL_ALREADY_CONFIRMED' },
    });
    expect(tx.refreshToken.create).toHaveBeenCalledOnce();
    await expect(service.confirmEmail(user.id, null)).rejects.toMatchObject({
      errorCode: 'EMAIL_ALREADY_CONFIRMED',
    });
    expect(tx.refreshToken.create).toHaveBeenCalledOnce();
  });

  it('rejects the transaction when session storage fails', async () => {
    const { service, db, tx } = setup();
    const failure = new Error('Session storage unavailable');
    tx.refreshToken.create.mockRejectedValue(failure);

    await expect(service.confirmEmail(user.id, null)).rejects.toBe(failure);
    await expect(db.$transaction.mock.results[0].value).rejects.toBe(failure);
    expect(tx.refreshToken.findMany).not.toHaveBeenCalled();
  });
});

describe('AuthService confirmation email resend', () => {
  const users = {
    findByEmail: vi.fn(),
    claimEmailConfirmationSend: vi.fn(),
  };
  const notifications = { sendSecret: vi.fn() };
  const config = {
    get: vi.fn((key: string) =>
      key === 'jwt'
        ? { emailTokenSecret: 'email-secret' }
        : { domain: 'https://app.example.com' },
    ),
  };
  const service = new AuthService(
    testDb(),
    users as unknown as UserService,
    { signAsync: vi.fn().mockResolvedValue('email-token') } as never,
    notifications as unknown as NotificationsService,
    config as unknown as ConfigService,
    {} as never,
    {} as never,
    {} as never,
  );
  const dto = { email: 'anna@example.com' };

  beforeEach(() => {
    vi.clearAllMocks();
    users.findByEmail.mockResolvedValue({ ...user, emailVerifiedAt: null });
    users.claimEmailConfirmationSend.mockResolvedValue(true);
  });

  it('sends a new confirmation link to an unconfirmed user', async () => {
    await service.resendConfirmationEmail(dto);

    expect(users.claimEmailConfirmationSend).toHaveBeenCalledWith(
      user.id,
      expect.any(Date),
    );
    const cutoff = users.claimEmailConfirmationSend.mock.calls[0][1] as Date;
    expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(60_000);
    expect(notifications.sendSecret).toHaveBeenCalledOnce();
    expect(notifications.sendSecret.mock.calls[0][0].toEmail()).toEqual({
      to: user.email,
      data: {
        confirmLink:
          'https://app.example.com/auth/confirm-email?token=email-token',
      },
    });
  });

  it.each([
    ['unknown', null],
    ['already confirmed', user],
  ])('succeeds without sending for an %s email', async (_, found) => {
    users.findByEmail.mockResolvedValue(found);
    await service.resendConfirmationEmail(dto);
    expect(users.claimEmailConfirmationSend).not.toHaveBeenCalled();
    expect(notifications.sendSecret).not.toHaveBeenCalled();
  });

  it('rejects a resend inside the cooldown without sending', async () => {
    users.claimEmailConfirmationSend.mockResolvedValue(false);
    await expect(service.resendConfirmationEmail(dto)).rejects.toMatchObject({
      status: 429,
    });
    expect(notifications.sendSecret).not.toHaveBeenCalled();
  });
});
