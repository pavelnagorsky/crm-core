import { BillingPeriod, Prisma } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AI_PACKS } from '../../testing/ai-addon.fixtures.js';
import { AiPackService } from './ai-pack.service.js';

const price = (currency = 'BYN') => ({
  countryCode: 'BY',
  billingPeriod: BillingPeriod.MONTH,
  currency,
  amount: '29.00',
});

function setup({ inUse = [] as number[], requested = [] as number[] } = {}) {
  const tx = {
    aiPack: {
      // The packs the new list leaves out.
      findMany: vi.fn(
        async ({ where }: { where?: { dialogs: { notIn: number[] } } }) =>
          AI_PACKS.filter(
            ({ dialogs }) => !where?.dialogs.notIn.includes(dialogs),
          ),
      ),
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    aiPackPrice: { deleteMany: vi.fn(), createMany: vi.fn() },
    subscriptionPayment: {
      findMany: vi.fn(async () =>
        requested.map((addonDialogs) => ({ addonDialogs })),
      ),
    },
  };
  const db = { ...tx, $transaction: (run: (t: unknown) => unknown) => run(tx) };
  const addons = {
    countByPack: vi.fn(async () => new Map(inUse.map((size) => [size, 2]))),
  };
  const service = new AiPackService(testDb(db), addons as never);
  return { service, tx };
}

const keep150 = {
  packs: [{ dialogs: 150, active: true, prices: [price()] }],
} as never;

describe('AiPackService', () => {
  it.each([
    ['a paid month', { inUse: [150, 500] }],
    ['an open request', { requested: [500] }],
  ])('a pack with %s is not deleted, its price stays', async (_, given) => {
    const { service, tx } = setup(given);
    await expect(service.replace(keep150)).rejects.toMatchObject({
      errorCode: ErrorCode.AI_PACK_IN_USE.code,
      payload: { dialogs: [500] },
    });
    expect(tx.aiPack.deleteMany).not.toHaveBeenCalled();
    expect(tx.aiPackPrice.deleteMany).not.toHaveBeenCalled();
  });

  it('a pack nobody has is deleted; a busy one may go off sale', async () => {
    const { service, tx } = setup({ inUse: [150] });
    await service.replace({
      packs: [{ dialogs: 150, active: false, prices: [price()] }],
    } as never);
    expect(tx.aiPack.deleteMany).toHaveBeenCalledWith({
      where: { dialogs: { notIn: [150] } },
    });
    expect(tx.aiPack.upsert.mock.calls[0][0].update).toEqual({ active: false });
  });

  it('tells how many businesses have each pack', async () => {
    const { service } = setup({ inUse: [500] });
    const packs = await service.findAllInUse();
    expect(
      packs.map(({ dialogs, activeCount }) => [dialogs, activeCount]),
    ).toEqual([
      [150, 0],
      [500, 2],
    ]);
    expect(packs[0].prices[0].amount).toBeInstanceOf(Prisma.Decimal);
  });
});
