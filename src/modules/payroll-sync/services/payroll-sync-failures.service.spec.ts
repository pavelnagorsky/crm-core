import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../payroll/constants/payroll-sync.constants.js';
import { PayrollSyncFailureKind } from '../enums/payroll-sync-failure-kind.enum.js';
import { PayrollSyncFailuresService } from './payroll-sync-failures.service.js';

function message(id: string, data: object) {
  return {
    id,
    type: 'x',
    version: 1,
    occurredAt: '2026-12-06T10:00:00.000Z',
    data,
  };
}

describe('PayrollSyncFailuresService', () => {
  function setup(failed: object[]) {
    const events = { failed: vi.fn().mockResolvedValue(failed) };
    const bookings = {
      findIncludingDeleted: vi.fn().mockResolvedValue({
        id: 'visit-1',
        startAt: new Date('2026-05-12T09:00:00Z'),
        items: [{ staffId: 'anna' }],
      }),
    };
    const orders = {
      soldLines: vi.fn().mockResolvedValue({
        orderId: 'sale-1',
        bookingId: null,
        lines: [
          {
            sellerStaffId: 'olga',
            occurredAt: new Date('2026-05-14T08:00:00Z'),
          },
        ],
      }),
    };
    const service = new PayrollSyncFailuresService(
      testDb({ $transaction: (work: (tx: unknown) => unknown) => work({}) }),
      events as never,
      bookings as never,
      orders as never,
      { findAccount: vi.fn() } as never,
      {
        getLocalesByIds: async () =>
          new Map([['loc', { timezone: 'Europe/Minsk', currency: 'BYN' }]]),
      } as never,
      {
        namesByIds: async () =>
          new Map([
            ['anna', 'Анна'],
            ['olga', 'Ольга'],
          ]),
      } as never,
      {
        findForPayroll: async () => ({
          startAt: new Date('2026-05-15T16:00:00Z'),
          staffId: 'anna',
        }),
      } as never,
    );
    return { service, events };
  }

  it('lists each failed visit and sale once, by day, with its staff', async () => {
    const { service, events } = setup([
      message('e-1', { orderId: 'sale-1' }),
      message('e-2', { bookingId: 'visit-1' }),
      message('e-3', { bookingId: 'visit-1' }),
      message('e-4', { sessionId: 'session-1' }),
    ]);

    await expect(service.list('loc')).resolves.toEqual([
      {
        kind: PayrollSyncFailureKind.VISIT,
        sourceId: 'visit-1',
        date: '2026-05-12',
        staffNames: ['Анна'],
      },
      {
        kind: PayrollSyncFailureKind.SALE,
        sourceId: 'sale-1',
        date: '2026-05-14',
        staffNames: ['Ольга'],
      },
      {
        kind: PayrollSyncFailureKind.GROUP_SESSION,
        sourceId: 'session-1',
        date: '2026-05-15',
        staffNames: ['Анна'],
      },
    ]);
    expect(events.failed).toHaveBeenCalledWith(PAYROLL_EARNINGS_QUEUE, 'loc');
  });

  it('is empty without failed events', async () => {
    const { service } = setup([]);
    await expect(service.list('loc')).resolves.toEqual([]);
  });
});
