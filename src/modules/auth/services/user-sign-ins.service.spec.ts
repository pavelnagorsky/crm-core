import { SignInMethod } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { UserSignInsService } from './user-sign-ins.service.js';

function setup() {
  const userSignIn = {
    create: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
  };
  const users = { markSeen: vi.fn().mockResolvedValue(undefined) };
  const db = { userSignIn };
  return {
    db,
    userSignIn,
    users,
    service: new UserSignInsService(testDb(db), users as never),
  };
}

describe('UserSignInsService', () => {
  it('writes the sign-in and the visit, a long browser name is cut', async () => {
    const { service, userSignIn, users } = setup();

    await service.record('user-1', SignInMethod.PASSWORD, 'x'.repeat(600));

    expect(userSignIn.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        method: SignInMethod.PASSWORD,
        userAgent: 'x'.repeat(512),
      },
    });
    expect(users.markSeen).toHaveBeenCalledWith('user-1', expect.any(Date));
  });

  it('keeps 90 days', async () => {
    const { service, userSignIn } = setup();

    await expect(
      service.purgeExpired(new Date('2026-12-27T00:00:00Z')),
    ).resolves.toBe(2);

    expect(userSignIn.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date('2026-09-28T00:00:00Z') } },
    });
  });
});
