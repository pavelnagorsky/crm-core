import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AccountAdminService } from './account-admin.service.js';

describe('AccountAdminService', () => {
  const calls: string[] = [];
  const tx = {
    refreshToken: {
      deleteMany: vi.fn(async () => void calls.push('tokens')),
    },
  };
  const db = {
    $transaction: async (work: (client: unknown) => Promise<void>) => {
      await work(tx);
      calls.push('commit');
    },
  };
  const users = {
    findById: vi.fn(),
    revokeSessions: vi.fn(async () => void calls.push('revoke')),
  };
  const auth = { resendConfirmationEmail: vi.fn() };
  const access = {
    invalidateUsers: vi.fn(async () => void calls.push('invalidate')),
  };
  const notifications = { enqueue: vi.fn() };
  const config = { get: () => ({ domain: 'https://klendo.test' }) };
  const service = new AccountAdminService(
    testDb(db),
    users as never,
    auth as never,
    access as never,
    notifications as never,
    config as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
  });

  it('drops the tokens and the access cache after the commit', async () => {
    await service.endSessions('u1');
    expect(calls).toEqual(['tokens', 'revoke', 'commit', 'invalidate']);
    expect(access.invalidateUsers).toHaveBeenCalledWith(['u1']);
  });

  it('sends the confirmation only to an unconfirmed email', async () => {
    users.findById.mockResolvedValue({
      email: 'a@example.com',
      emailVerifiedAt: null,
    });
    await service.resendConfirmation('u1');
    expect(auth.resendConfirmationEmail).toHaveBeenCalledWith({
      email: 'a@example.com',
    });

    users.findById.mockResolvedValue({
      email: 'a@example.com',
      emailVerifiedAt: new Date(),
    });
    await expect(service.resendConfirmation('u1')).rejects.toMatchObject({
      message: ErrorCode.EMAIL_ALREADY_CONFIRMED.message,
    });
  });

  it('refuses a letter to a person without an email', async () => {
    users.findById.mockResolvedValue({ email: null });
    await expect(service.sendPasswordHelp('u1')).rejects.toBeDefined();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });
});
