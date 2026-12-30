import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import { AccountCodePurpose, PrismaClient } from '@prisma/client';
import { compare, hash } from 'bcrypt';
import { AccountCodesService } from '../src/modules/auth/services/account-codes.service.js';
import { AccountCredentialsService } from '../src/modules/auth/services/account-credentials.service.js';
import { AccountSessionsService } from '../src/modules/auth/services/account-sessions.service.js';
import { AuthService } from '../src/modules/auth/services/auth.service.js';
import { UserService } from '../src/modules/user/services/user.service.js';
import { isConnectionLive } from '../src/modules/oauth-server/utils/is-connection-live.js';
import { isLinkLive } from '../src/modules/telegram/rules/is-link-live.js';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';

/**
 * «Настройки профиля» against a real PostgreSQL: the password, the email, the phone and the sessions of a person.
 * Needs a migrated database in TEST_DATABASE_URL. The people are created for a test and deleted after it.
 */
const url = process.env.TEST_DATABASE_URL;
const AGENT = 'test-browser';
const PASSWORD = 'OldPassword1';
const NEW_PASSWORD = 'NewPassword2';

describe.skipIf(!url)('account settings on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, max: 10 }),
  });
  const database = testDb(db);
  const config = new ConfigService({
    jwt: { accessTokenSecret: 'access', refreshTokenSecret: 'refresh' },
    emailConfig: { supportEmail: 'support@klendo.test' },
  });
  const notifications = { sendSecret: vi.fn(), enqueue: vi.fn() };
  const access = { invalidateUsers: vi.fn() };
  const users = new UserService(database);
  const codes = new AccountCodesService(database);
  const auth = new AuthService(
    database,
    users,
    new JwtService(),
    notifications as never,
    config,
    access as never,
    {} as never,
    { record: vi.fn() } as never,
  );
  const sessions = new AccountSessionsService(
    database,
    auth,
    users,
    access as never,
  );
  const credentials = new AccountCredentialsService(
    database,
    users,
    codes,
    sessions,
    notifications as never,
    config,
  );
  let passwordHash: string;
  let people: string[] = [];

  beforeAll(async () => {
    passwordHash = await hash(PASSWORD, 4);
  });
  beforeEach(() => vi.clearAllMocks());
  afterEach(async () => {
    await db.user.deleteMany({ where: { id: { in: people } } });
    people = [];
  });
  afterAll(() => db.$disconnect());

  const address = () => `account-${randomUUID()}@klendo.test`;
  async function person(withPassword = true) {
    const user = await db.user.create({
      data: {
        email: address(),
        emailVerifiedAt: new Date(),
        passwordHash: withPassword ? passwordHash : null,
      },
    });
    people.push(user.id);
    return user;
  }
  const reload = (id: string) => db.user.findUniqueOrThrow({ where: { id } });
  const sentCode = (): string =>
    notifications.sendSecret.mock.lastCall![0].toEmail().data.code;
  const failure = (errorCode: string) => ({ errorCode });
  /** Do the Telegram and the AI agent connected a minute ago still work? */
  async function connections(id: string): Promise<boolean[]> {
    const connectedAt = new Date(Date.now() - 60_000);
    const { sessionsRevokedAt } = await reload(id);
    const mark = { sessionsRevokedAt: sessionsRevokedAt?.getTime() ?? null };
    return [
      isLinkLive(connectedAt, mark),
      isConnectionLive(
        { createdAt: connectedAt, expiresAt: null, revokedAt: null },
        mark as never,
        new Date(),
      ),
    ];
  }

  describe('sessions', () => {
    it('lists live browsers, this one first', async () => {
      const user = await person();
      const mine = await auth.issueTokens(user, AGENT);
      await auth.issueTokens(user, 'other');
      await db.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: randomUUID(),
          expiryDate: new Date(Date.now() - 1000),
        },
      });
      const list = await sessions.list(user.id, mine.refreshToken);
      expect(
        list.map(({ userAgent, current }) => [userAgent, current]),
      ).toEqual([
        [AGENT, true],
        ['other', false],
      ]);
      expect(
        Math.abs(list[0].lastActiveAt.getTime() - Date.now()),
      ).toBeLessThan(30_000);
      const unknown = await sessions.list(user.id, undefined);
      expect(unknown.some(({ current }) => current)).toBe(false);
    });

    it('signs out other browsers and leaves the Telegram and AI agents', async () => {
      const user = await person();
      const other = await auth.issueTokens(user, 'other');
      const tokens = await sessions.endOthers(user.id, AGENT);
      const list = await sessions.list(user.id, tokens.refreshToken);
      expect(list).toMatchObject([{ userAgent: AGENT, current: true }]);
      await expect(
        auth.refresh(user.id, other.refreshToken, 'other'),
      ).rejects.toMatchObject(failure('UNAUTHORIZED'));
      const { signedOutAt, sessionsRevokedAt } = await reload(user.id);
      expect(signedOutAt).not.toBeNull();
      expect(sessionsRevokedAt).toBeNull();
      expect(await connections(user.id)).toEqual([true, true]);
      const { iat } = new JwtService().decode(tokens.accessToken);
      expect(iat * 1000).toBeGreaterThanOrEqual(signedOutAt!.getTime());
      expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith([user.id]);
    });

    it('leaves only this browser when another one refreshes at the same moment', async () => {
      for (let i = 0; i < 10; i++) {
        const user = await person();
        const other = await auth.issueTokens(user, 'other');
        const [, tokens] = await Promise.all([
          auth.refresh(user.id, other.refreshToken, 'other').catch(() => null),
          sessions.endOthers(user.id, AGENT),
        ]);
        const list = await sessions.list(user.id, tokens.refreshToken);
        expect(list).toMatchObject([{ userAgent: AGENT, current: true }]);
      }
    });
  });

  describe('password', () => {
    it('changes by the current one and ends everything else', async () => {
      const user = await person();
      const other = await auth.issueTokens(user, 'other');
      await codes.issue(user.id, AccountCodePurpose.PASSWORD);
      // Someone who knew the old password may have asked to move the account to their email.
      await codes.issue(user.id, AccountCodePurpose.EMAIL, address());
      const tokens = await credentials.changePassword(
        user.id,
        { currentPassword: PASSWORD, password: NEW_PASSWORD },
        AGENT,
      );
      const saved = await reload(user.id);
      expect(await compare(NEW_PASSWORD, saved.passwordHash!)).toBe(true);
      expect(await connections(user.id)).toEqual([false, false]);
      await expect(
        auth.refresh(user.id, other.refreshToken, 'other'),
      ).rejects.toMatchObject(failure('UNAUTHORIZED'));
      await expect(
        auth.refresh(user.id, tokens.refreshToken, AGENT),
      ).resolves.toBeDefined();
      expect(await db.accountCode.count({ where: { userId: user.id } })).toBe(
        0,
      );
    });

    it('saves one of two changes made with the same old password', async () => {
      const user = await person();
      const change = (password: string) =>
        credentials.changePassword(
          user.id,
          { currentPassword: PASSWORD, password },
          AGENT,
        );
      const answers = await Promise.allSettled([
        change(NEW_PASSWORD),
        change('OtherPassword3'),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(
        answers.find((answer) => answer.status === 'rejected')?.reason,
      ).toMatchObject(failure('INVALID_CURRENT_PASSWORD'));
    });

    it('refuses a wrong current one and changes nothing', async () => {
      const user = await person();
      await auth.issueTokens(user, 'other');
      await expect(
        credentials.changePassword(
          user.id,
          { currentPassword: 'Wrong1234', password: NEW_PASSWORD },
          AGENT,
        ),
      ).rejects.toMatchObject(failure('INVALID_CURRENT_PASSWORD'));
      expect((await reload(user.id)).passwordHash).toBe(passwordHash);
      expect(await sessions.list(user.id, undefined)).toHaveLength(1);
    });

    it('is set by a code when there was none, and the code works once', async () => {
      const user = await person(false);
      await expect(
        credentials.changePassword(
          user.id,
          { currentPassword: 'Any12345', password: NEW_PASSWORD },
          AGENT,
        ),
      ).rejects.toMatchObject(failure('PASSWORD_NOT_SET'));
      const code = await codes.issue(user.id, AccountCodePurpose.PASSWORD);
      const change = () =>
        credentials.changePassword(
          user.id,
          { code, password: NEW_PASSWORD },
          AGENT,
        );
      const answers = await Promise.allSettled([change(), change()]);
      expect(answers.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      await expect(change()).rejects.toMatchObject(
        failure('INVALID_RESET_CODE'),
      );
    });
  });

  describe('email', () => {
    it('changes by the code sent to the new address and tells the old one', async () => {
      const user = await person();
      const email = address();
      const current = await auth.issueTokens(user, AGENT);
      const passwordCode = await codes.issue(
        user.id,
        AccountCodePurpose.PASSWORD,
      );
      await credentials.requestEmailChange(user.id, {
        email,
        password: PASSWORD,
      });
      expect(notifications.sendSecret.mock.lastCall![0].toEmail().to).toBe(
        email,
      );
      expect((await reload(user.id)).email).toBe(user.email);
      const code = sentCode();
      await credentials.changeEmail(user.id, code);
      expect((await reload(user.id)).email).toBe(email);
      expect(notifications.enqueue.mock.lastCall![0].toEmail()).toEqual({
        to: user.email,
        data: { newEmail: email, supportEmail: 'support@klendo.test' },
      });
      // The password code went to the old address.
      await expect(
        codes.verify(user.id, AccountCodePurpose.PASSWORD, passwordCode),
      ).rejects.toMatchObject(failure('INVALID_RESET_CODE'));
      await expect(
        credentials.changeEmail(user.id, code),
      ).rejects.toMatchObject(failure('INVALID_RESET_CODE'));
      await expect(
        auth.refresh(user.id, current.refreshToken, AGENT),
      ).resolves.toBeDefined();
    });

    it('needs the current password', async () => {
      const [user, social] = [await person(), await person(false)];
      await expect(
        credentials.requestEmailChange(user.id, {
          email: address(),
          password: 'Wrong1234',
        }),
      ).rejects.toMatchObject(failure('INVALID_CURRENT_PASSWORD'));
      await expect(
        credentials.requestEmailChange(social.id, {
          email: address(),
          password: PASSWORD,
        }),
      ).rejects.toMatchObject(failure('PASSWORD_NOT_SET'));
      expect(notifications.sendSecret).not.toHaveBeenCalled();
    });

    it('refuses a taken address, also when it is taken after the code was sent', async () => {
      const [user, other] = [await person(), await person()];
      await expect(
        credentials.requestEmailChange(user.id, {
          email: other.email!,
          password: PASSWORD,
        }),
      ).rejects.toMatchObject(failure('EMAIL_ALREADY_IN_USE'));
      const email = address();
      await credentials.requestEmailChange(user.id, {
        email,
        password: PASSWORD,
      });
      await users.update(other.id, { email });
      await expect(
        credentials.changeEmail(user.id, sentCode()),
      ).rejects.toMatchObject(failure('EMAIL_ALREADY_IN_USE'));
      expect((await reload(user.id)).email).toBe(user.email);
      expect(notifications.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('codes', () => {
    it('keeps codes of two purposes apart', async () => {
      const user = await person();
      const password = await codes.issue(user.id, AccountCodePurpose.PASSWORD);
      const email = await codes.issue(
        user.id,
        AccountCodePurpose.EMAIL,
        address(),
      );
      await expect(
        codes.verify(user.id, AccountCodePurpose.PASSWORD, password),
      ).resolves.toMatchObject({ email: null });
      await expect(
        codes.verify(user.id, AccountCodePurpose.EMAIL, email),
      ).resolves.toMatchObject({ purpose: 'EMAIL' });
    });

    it('sends one code a minute, also for two requests at once', async () => {
      const user = await person();
      const answers = await Promise.allSettled([
        codes.issue(user.id, AccountCodePurpose.EMAIL, address()),
        codes.issue(user.id, AccountCodePurpose.EMAIL, address()),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(
        answers.find((answer) => answer.status === 'rejected')?.reason,
      ).toMatchObject(failure('RESET_CODE_RESEND_TOO_SOON'));
    });

    it('stops after five wrong guesses', async () => {
      const user = await person();
      const code = await codes.issue(user.id, AccountCodePurpose.PASSWORD);
      const wrong = code === '000000' ? '111111' : '000000';
      const verify = (value: string) =>
        codes.verify(user.id, AccountCodePurpose.PASSWORD, value);
      for (let i = 0; i < 5; i++)
        await expect(verify(wrong)).rejects.toMatchObject(
          failure('INVALID_RESET_CODE'),
        );
      await expect(verify(code)).rejects.toMatchObject(
        failure('INVALID_RESET_CODE'),
      );
    });
  });

  describe('profile', () => {
    it('answers that the phone is taken and drops the confirmation of a new one', async () => {
      const [user, other] = [await person(), await person()];
      const phone = () =>
        `+37500${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
      const [first, second] = [phone(), phone()];
      await users.updateProfile(other.id, { phone: first });
      await expect(
        users.updateProfile(user.id, { phone: first }),
      ).rejects.toMatchObject(failure('PHONE_ALREADY_IN_USE'));
      await users.update(other.id, { phoneVerifiedAt: new Date() });
      await expect(
        users.updateProfile(other.id, { phone: first, firstName: 'Анна' }),
      ).resolves.toMatchObject({ phoneVerifiedAt: expect.any(Date) });
      await expect(
        users.updateProfile(other.id, { phone: second }),
      ).resolves.toMatchObject({ phoneVerifiedAt: null });
      await expect(
        users.updateProfile(other.id, { phone: null }),
      ).resolves.toMatchObject({ phone: null });
    });
  });
});
