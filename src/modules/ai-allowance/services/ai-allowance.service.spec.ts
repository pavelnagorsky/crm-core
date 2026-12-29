import { AiFeature } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../../database/database.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { AiAllowanceService } from './ai-allowance.service.js';
import { AiNoticesService } from './ai-notices.service.js';
import { AiSettings } from './ai-settings.service.js';
import { AiSpendingService } from './ai-spending.service.js';

const paid = {
  on: true,
  hasPaid: true,
  period: '2026-12',
  limit: 1_000,
  renewsOn: '2027-01-01',
};

function setup({
  access = paid as object,
  enabled = true,
  count = 1,
  over = false,
} = {}) {
  const aiAllowanceUse = {
    findUnique: vi.fn().mockResolvedValue({ used: 640 }),
    createMany: vi.fn(),
    updateMany: vi.fn(),
    updateManyAndReturn: vi
      .fn()
      .mockResolvedValue(count ? [{ used: 641 }] : []),
  };
  const db = { aiAllowanceUse } as unknown as DatabaseService;
  const billing = {
    aiAccess: vi.fn().mockResolvedValue(access),
  } as unknown as BillingFacade;
  const notices = { requestsUsed: vi.fn() };
  const isOver = vi.fn().mockResolvedValue(over);
  const service = new AiAllowanceService(
    testDb(db),
    billing,
    { enabled } as AiSettings,
    notices as unknown as AiNoticesService,
    { isOver } as unknown as AiSpendingService,
  );
  return { service, db, notices, isOver };
}

const person = { permissions: {} };
const admin = { permissions: { '*': ['*'] } } as unknown as typeof person;
const counted = { free: false };
const scope = { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT };

describe('view', () => {
  it('shows what is used', async () => {
    expect(await setup().service.view(person, scope)).toEqual({
      on: true,
      allowance: { used: 640, limit: 1_000, renewsOn: '2027-01-01' },
    });
  });

  it.each([{ enabled: false }, { access: { on: false } }])(
    'is off: %j',
    async (options) => {
      expect(await setup(options).service.view(person, scope)).toEqual({
        on: false,
        allowance: null,
      });
    },
  );

  it('is on for an administrator of Klendo in any business, uncounted', async () => {
    const { service } = setup({ access: { on: false } });
    expect(await service.view(admin, scope)).toEqual({
      on: true,
      allowance: null,
    });
    expect(
      await setup({ enabled: false }).service.view(admin, scope),
    ).toMatchObject({ on: false });
  });
});

describe('take', () => {
  it('takes a request of the period', async () => {
    const { service, db, notices } = setup();
    expect(
      await inTransaction(db, () => service.take(person, scope, counted)),
    ).toBe('2026-12');
    expect(db.aiAllowanceUse.updateManyAndReturn).toHaveBeenCalledWith({
      where: { ...scope, period: '2026-12', used: { lt: 1_000 } },
      data: { used: { increment: 1 } },
      select: { used: true },
    });
    expect(notices.requestsUsed).toHaveBeenCalledWith(scope, {
      used: 641,
      limit: 1_000,
      period: '2026-12',
      renewsOn: '2027-01-01',
    });
  });

  it.each([true, false])(
    'tells the day ceiling whether the business has paid: %s',
    async (hasPaid) => {
      const { service, db, isOver } = setup({ access: { ...paid, hasPaid } });
      await inTransaction(db, () => service.take(person, scope, counted));
      expect(isOver).toHaveBeenCalledWith(
        scope.feature,
        { hasPaid },
        expect.any(Date),
      );
    },
  );

  it.each([
    ['a free one', person, { free: true }],
    ['an administrator of Klendo', admin, counted],
  ])('does not count %s', async (_, who, how) => {
    const { service, db } = setup({ count: 0, over: who === admin });
    expect(
      await inTransaction(db, () => service.take(who, scope, how)),
    ).toBeNull();
    expect(db.aiAllowanceUse.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it.each([
    [{ access: { on: false } }, counted, 'AI_OFF'],
    // A free answer is not a way around it.
    [{ access: { on: false } }, { free: true }, 'AI_OFF'],
    [{ enabled: false }, counted, 'AI_OFF'],
    [{ count: 0 }, counted, 'AI_ALLOWANCE_OVER'],
    [{ over: true }, counted, 'AI_PAUSED'],
    [{ over: true }, { free: true }, 'AI_PAUSED'],
  ])('refuses %j %j', async (options, how, code) => {
    const { service, db } = setup(options);
    await expect(
      inTransaction(db, () => service.take(person, scope, how)),
    ).rejects.toMatchObject({
      errorCode: code,
    });
  });
});

it('gives a request back, never below zero', async () => {
  const { service, db } = setup();
  await inTransaction(db, () => service.release(scope, '2026-12'));
  expect(db.aiAllowanceUse.updateMany).toHaveBeenCalledWith({
    where: { ...scope, period: '2026-12', used: { gt: 0 } },
    data: { used: { decrement: 1 } },
  });
});
