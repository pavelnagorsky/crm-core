import { hash } from 'bcrypt';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { PASSWORD_HASH_ROUNDS } from '../constants/auth.constants.js';
import { AccountCodesService } from './account-codes.service.js';
import { PasswordResetService } from './password-reset.service.js';

describe('PasswordResetService', () => {
  let codeHash: string;
  beforeAll(async () => {
    codeHash = await hash('123456', PASSWORD_HASH_ROUNDS);
  });

  function setup() {
    const record = {
      id: 'reset',
      userId: 'user',
      codeHash,
      failedAttempts: 0,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(Date.now() - 120_000),
    };
    const tx = {
      accountCode: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      refreshToken: { deleteMany: vi.fn() },
    };
    const db = {
      accountCode: {
        findUnique: vi.fn().mockResolvedValue(record),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn(),
      },
      $transaction: vi.fn(async (run: (value: typeof tx) => unknown) => {
        const result = await run(tx);
        committed = true;
        return result;
      }),
    };
    const users = {
      findByEmail: vi
        .fn()
        .mockResolvedValue({ id: 'user', email: 'user@example.com' }),
      update: vi.fn(),
      revokeSessions: vi.fn(),
    };
    // The cached access is dropped only after the transaction commits.
    let committed = false;
    const access = {
      invalidateUsers: vi.fn(async () => {
        expect(committed).toBe(true);
      }),
    };
    const notifications = { sendSecret: vi.fn() };
    const database = testDb(db);
    const service = new PasswordResetService(
      database,
      users as never,
      notifications as never,
      access as never,
      new AccountCodesService(database),
    );
    return { record, tx, db, users, access, notifications, service };
  }
  const request = {
    email: 'user@example.com',
    code: '123456',
    password: 'NewPassword123',
  };

  it('keeps the existing email confirmation date', async () => {
    const { service, users } = setup();
    const emailVerifiedAt = new Date('2026-01-01T00:00:00Z');
    users.findByEmail.mockResolvedValue({
      id: 'user',
      email: 'user@example.com',
      emailVerifiedAt,
    });
    await service.reset(request);
    expect(users.update).toHaveBeenCalledWith('user', {
      passwordHash: expect.any(String),
      emailVerifiedAt,
    });
  });
  it('consumes the code, changes the password, confirms the email and revokes refresh tokens in the same transaction', async () => {
    const { service, tx, users, access } = setup();
    await service.reset(request);
    expect(tx.accountCode.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'reset',
        codeHash,
        failedAttempts: { lt: 5 },
        expiresAt: { gt: expect.any(Date) },
      }),
    });
    expect(users.update).toHaveBeenCalledWith('user', {
      passwordHash: expect.any(String),
      emailVerifiedAt: expect.any(Date),
    });
    expect(tx.refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user' },
    });
    expect(users.revokeSessions).toHaveBeenCalledWith('user');
    expect(access.invalidateUsers).toHaveBeenCalledExactlyOnceWith(['user']);
  });
  it('rejects a code consumed or replaced while the password was being hashed', async () => {
    const { service, tx, users, access } = setup();
    tx.accountCode.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.reset(request)).rejects.toMatchObject({
      errorCode: 'INVALID_RESET_CODE',
    });
    expect(users.update).not.toHaveBeenCalled();
    expect(users.revokeSessions).not.toHaveBeenCalled();
    expect(access.invalidateUsers).not.toHaveBeenCalled();
  });
  it('records a failed guess without changing credentials', async () => {
    const { service, db, users } = setup();
    await expect(
      service.reset({ ...request, code: '000000' }),
    ).rejects.toMatchObject({ errorCode: 'INVALID_RESET_CODE' });
    expect(db.accountCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'reset', codeHash, failedAttempts: { lt: 5 } },
      data: { failedAttempts: { increment: 1 } },
    });
    expect(users.update).not.toHaveBeenCalled();
  });
  it('rejects even a correct code after the attempt limit', async () => {
    const { service, record, db } = setup();
    record.failedAttempts = 5;
    await expect(service.reset(request)).rejects.toMatchObject({
      errorCode: 'INVALID_RESET_CODE',
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('does not revoke sessions or drop cached access if the password transaction fails', async () => {
    const { service, users, access } = setup();
    users.update.mockRejectedValue(new Error('storage unavailable'));
    await expect(service.reset(request)).rejects.toThrow('storage unavailable');
    expect(users.revokeSessions).not.toHaveBeenCalled();
    expect(access.invalidateUsers).not.toHaveBeenCalled();
  });
  it('does not email a code if a concurrent request already refreshed it', async () => {
    const { service, db, notifications } = setup();
    db.accountCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.request({ email: request.email }),
    ).rejects.toMatchObject({ errorCode: 'RESET_CODE_RESEND_TOO_SOON' });
    expect(notifications.sendSecret).not.toHaveBeenCalled();
  });
});
