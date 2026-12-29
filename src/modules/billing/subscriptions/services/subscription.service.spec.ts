import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import {
  minsk,
  subscription,
  SubscriptionClientMock,
  subscriptionClients,
} from '../../testing/subscription.fixtures.js';
import { SubscriptionService } from './subscription.service.js';

describe('SubscriptionService', () => {
  const cache = { invalidate: vi.fn() };
  let tx: SubscriptionClientMock;
  let service: SubscriptionService;

  beforeEach(() => {
    vi.clearAllMocks();
    const { db, tx: clientTx } = subscriptionClients();
    tx = clientTx;
    service = new SubscriptionService(testDb(db), cache as never);
  });

  describe('locks', () => {
    it('lockOrThrow without a row is SUBSCRIPTION_NOT_STARTED', async () => {
      tx.$queryRaw.mockResolvedValue([]);
      const error = await inTransaction(tx, () =>
        service.lockOrThrow('brand-1'),
      ).catch((e) => e);
      expect(error).toBeInstanceOf(AppException);
      expect(error.errorCode).toBe(ErrorCode.SUBSCRIPTION_NOT_STARTED.code);
      expect(tx.subscription.findUnique).not.toHaveBeenCalled();
    });

    it('lock reads the row after FOR NO KEY UPDATE in the same transaction', async () => {
      tx.$queryRaw.mockResolvedValue([{ id: 'sub-1' }]);
      tx.subscription.findUnique.mockResolvedValue(subscription());
      await expect(
        inTransaction(tx, () => service.lock('brand-1')),
      ).resolves.toMatchObject({ id: 'sub-1' });
      expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain(
        'FOR NO KEY UPDATE',
      );
      expect(tx.$queryRaw.mock.calls[0][1]).toBe('brand-1');
    });
  });

  it('searchByUrgency: the nearest end, then the ended ones from the latest, on every page', async () => {
    const now = minsk('2026-12-10');
    const rows = ['2026-12-20', '2026-12-05', '2026-12-10', '2026-12-12'].map(
      (date) => ({ id: date, accessEndsAt: minsk(date) }),
    );
    type Args = {
      where: { AND: [unknown, { accessEndsAt: { gt?: Date } }] };
      skip?: number;
      take?: number;
    };
    const matching = ({ where }: Pick<Args, 'where'>) => {
      const isAhead = !!where.AND[1].accessEndsAt.gt;
      return rows
        .filter(({ accessEndsAt }) => accessEndsAt > now === isAhead)
        .sort(
          (a, b) =>
            (a.accessEndsAt.getTime() - b.accessEndsAt.getTime()) *
            (isAhead ? 1 : -1),
        );
    };
    const db = {
      $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
      subscription: {
        findMany: async (args: Args) =>
          matching(args).slice(
            args.skip,
            args.take === undefined ? undefined : args.skip! + args.take,
          ),
        count: async (args: Args) => matching(args).length,
      },
    };
    const paged = new SubscriptionService(testDb(db), cache as never);
    const ids = async (skip?: number, take?: number) => {
      const page = await paged.searchByUrgency({}, now, { skip, take });
      expect(page.totalItems).toBe(4);
      return page.items.map(({ id }) => id);
    };
    const all = ['2026-12-12', '2026-12-20', '2026-12-10', '2026-12-05'];
    expect(await ids(0)).toEqual(all);
    for (const take of [1, 2, 3])
      for (const skip of [0, 1, 2, 3, 4])
        expect(await ids(skip, take)).toEqual(all.slice(skip, skip + take));
  });
});
