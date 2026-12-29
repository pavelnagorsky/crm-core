import { LoyaltyAccountStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AbonementCoverageState } from '../../loyalty/interfaces/abonement-coverage-state.interface.js';
import { BookingAbonementReleaseSubscriber } from './booking-abonement-release.subscriber.js';

function setup(state: AbonementCoverageState | null) {
  const tx = { $executeRaw: vi.fn() };
  const db = { $transaction: vi.fn(async (run) => run(tx)) };
  const loyalty = {
    lockAbonementAccounts: vi.fn(),
    abonementCoverageState: vi.fn(async () => state),
  };
  const release = { release: vi.fn(async () => []) };
  const subscriber = new BookingAbonementReleaseSubscriber(
    testDb(db),
    loyalty as never,
    release as never,
  );
  return { subscriber, loyalty, release, tx };
}

const event = { data: { accountId: 'acc' } } as never;
const active = (
  state: Partial<AbonementCoverageState> = {},
): AbonementCoverageState => ({
  status: LoyaltyAccountStatus.ACTIVE,
  clientId: 'olga',
  freezes: [],
  ...state,
});

describe('BookingAbonementReleaseSubscriber', () => {
  it('a voided sale releases every future booking with its reason', async () => {
    const { subscriber, release, loyalty } = setup(
      active({ status: LoyaltyAccountStatus.VOIDED }),
    );

    await subscriber.onAbonementVoided(event);

    expect(loyalty.lockAbonementAccounts).toHaveBeenCalledWith(['acc']);
    expect(release.release).toHaveBeenCalledExactlyOnceWith({
      accountId: 'acc',
      reason: 'SALE_VOIDED',
    });
  });

  it('a refund releases every future booking as a refund', async () => {
    const { subscriber, release } = setup(
      active({ status: LoyaltyAccountStatus.VOIDED }),
    );

    await subscriber.onAbonementChanged(event);

    expect(release.release).toHaveBeenCalledExactlyOnceWith({
      accountId: 'acc',
      reason: 'REFUND',
    });
  });

  it('an active abonement keeps the bookings of its client off its freeze days', async () => {
    const { subscriber, release } = setup(
      active({
        freezes: [
          { startDate: '2030-01-10', endDate: '2030-01-11' },
          { startDate: '2030-02-01', endDate: '2030-01-31' },
        ],
      }),
    );

    await subscriber.onAbonementChanged(event);

    expect(release.release.mock.calls).toEqual([
      [{ accountId: 'acc', exceptClientId: 'olga', reason: 'TRANSFER' }],
      [
        {
          accountId: 'acc',
          from: '2030-01-10',
          to: '2030-01-11',
          reason: 'FREEZE',
        },
      ],
      [
        {
          accountId: 'acc',
          from: '2030-02-01',
          to: '2030-01-31',
          reason: 'FREEZE',
        },
      ],
    ]);
  });

  it('an unknown account changes nothing', async () => {
    const { subscriber, release } = setup(null);

    await subscriber.onAbonementChanged(event);

    expect(release.release).not.toHaveBeenCalled();
  });
});
