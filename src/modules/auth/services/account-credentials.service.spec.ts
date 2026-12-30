import { ConfigService } from '@nestjs/config';
import { AccountCodePurpose } from '@prisma/client';
import { hash } from 'bcrypt';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AccountCredentialsService } from './account-credentials.service.js';

/** The rules without a database; races and constraints are in test/account-settings.e2e-spec.ts. */
describe('AccountCredentialsService', () => {
  const tokens = { accessToken: 'a', refreshToken: 'r' };
  const change = { password: 'NewPassword2' };
  let passwordHash: string;
  beforeAll(async () => {
    passwordHash = await hash('OldPassword1', 4);
  });

  function setup(saved: string | null = passwordHash) {
    const user = { id: 'u', email: 'old@klendo.test', passwordHash: saved };
    const record = {
      purpose: AccountCodePurpose.EMAIL,
      email: 'n@klendo.test',
    };
    const users = {
      findById: vi.fn().mockResolvedValue(user),
      findLocked: vi.fn().mockResolvedValue(user),
      findByEmail: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
      changeEmail: vi.fn(),
    };
    const codes = {
      issue: vi.fn().mockResolvedValue('123456'),
      verify: vi.fn().mockResolvedValue(record),
      consume: vi.fn(),
      drop: vi.fn(),
      dropAll: vi.fn(),
    };
    const sessions = { restart: vi.fn().mockResolvedValue(tokens) };
    const notifications = { sendSecret: vi.fn(), enqueue: vi.fn() };
    const service = new AccountCredentialsService(
      testDb({
        $transaction: vi.fn((run: (tx: object) => unknown) => run({})),
      }),
      users as never,
      codes as never,
      sessions as never,
      notifications as never,
      new ConfigService({ emailConfig: { supportEmail: 's@klendo.test' } }),
    );
    return { user, users, codes, sessions, notifications, service };
  }

  it('changes the password by the current one and drops every waiting code', async () => {
    const { service, users, codes } = setup();
    await expect(
      service.changePassword(
        'u',
        { ...change, currentPassword: 'OldPassword1' },
        null,
      ),
    ).resolves.toBe(tokens);
    expect(users.update).toHaveBeenCalledOnce();
    expect(codes.dropAll).toHaveBeenCalledWith('u');
  });

  it('refuses a wrong current password and one changed meanwhile', async () => {
    const { service, users, user, sessions } = setup();
    const attempt = (currentPassword: string) =>
      service.changePassword('u', { ...change, currentPassword }, null);
    const refused = { errorCode: 'INVALID_CURRENT_PASSWORD' };
    await expect(attempt('Wrong1234')).rejects.toMatchObject(refused);
    users.findLocked.mockResolvedValue({ ...user, passwordHash: 'newer' });
    await expect(attempt('OldPassword1')).rejects.toMatchObject(refused);
    expect(sessions.restart).not.toHaveBeenCalled();
  });

  it('sets the first password only by a code', async () => {
    const { service, codes } = setup(null);
    await expect(
      service.changePassword('u', { ...change, currentPassword: 'x' }, null),
    ).rejects.toMatchObject({ errorCode: 'PASSWORD_NOT_SET' });
    await service.changePassword('u', { ...change, code: '123456' }, null);
    expect(codes.consume).toHaveBeenCalledOnce();
  });

  it('sends no code to a taken email', async () => {
    const { service, users, codes, notifications } = setup();
    users.findByEmail.mockResolvedValue({ id: 'other' });
    await expect(
      service.requestEmailChange('u', {
        email: 'taken@klendo.test',
        password: 'OldPassword1',
      }),
    ).rejects.toMatchObject({ errorCode: 'EMAIL_ALREADY_IN_USE' });
    expect(codes.issue).not.toHaveBeenCalled();
    expect(notifications.sendSecret).not.toHaveBeenCalled();
  });

  it('moves the account to the email of the code and writes to the old one', async () => {
    const { service, users, notifications } = setup();
    await service.changeEmail('u', '123456');
    expect(users.changeEmail).toHaveBeenCalledWith('u', 'n@klendo.test');
    expect(notifications.enqueue.mock.lastCall![0].toEmail().to).toBe(
      'old@klendo.test',
    );
  });
});
