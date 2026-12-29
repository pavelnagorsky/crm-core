import { PayrollPeriodStatus } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { PayrollPeriodService } from './payroll-period.service.js';

describe('PayrollPeriodService write coordination', () => {
  const actor = { name: 'Owner', role: AuditActorRole.OWNER, id: 'owner' };
  function setup() {
    const period = {
      id: 'period',
      locationId: 'location',
      status: PayrollPeriodStatus.CALCULATED,
      results: [],
    };
    const tx = {
      payrollPeriod: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    };
    const db = {
      payrollPeriod: { findUnique: vi.fn().mockResolvedValue(period) },
      $transaction: vi.fn(
        async (run: (client: typeof tx) => Promise<unknown>) => run(tx),
      ),
    };
    const locks = { lockLocation: vi.fn(), lockUnchangedPeriod: vi.fn() };
    const events = { publish: vi.fn() };
    const earnings = { moveUncounted: vi.fn().mockResolvedValue([]) };
    const service = new PayrollPeriodService(
      testDb(db),
      earnings as never,
      {
        getLocale: vi
          .fn()
          .mockResolvedValue({ currency: 'BYN', timezone: 'Europe/Minsk' }),
      } as never,
      events as never,
      {} as never,
      locks as never,
      { assertSynced: vi.fn() } as never,
    );
    return { service, tx, locks, events, period, earnings };
  }

  it('checks overlapping dates after acquiring the location lock', async () => {
    const { service, tx, locks } = setup();
    tx.payrollPeriod.findFirst.mockResolvedValue({ id: 'other' });
    await expect(
      service.create(
        'location',
        { startDate: '2026-10-01', endDate: '2026-10-31' },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'PAYROLL_PERIOD_OVERLAP' });
    expect(locks.lockLocation).toHaveBeenCalledWith('location');
    expect(locks.lockLocation.mock.invocationCallOrder[0]).toBeLessThan(
      tx.payrollPeriod.findFirst.mock.invocationCallOrder[0],
    );
    expect(tx.payrollPeriod.create).not.toHaveBeenCalled();
  });

  it.each(['approve', 'delete'] as const)(
    'rejects stale %s without writing or emitting audit',
    async (operation) => {
      const { service, tx, locks, events } = setup();
      locks.lockUnchangedPeriod.mockRejectedValue(
        new Error('concurrent change'),
      );
      await expect(service[operation]('period', actor)).rejects.toThrow(
        'concurrent change',
      );
      expect(tx.payrollPeriod.update).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    },
  );

  it('approve moves what the calculation did not count, in its transaction after the status change', async () => {
    const { service, tx, earnings, events } = setup();
    const saved = { id: 'period', status: PayrollPeriodStatus.APPROVED };
    tx.payrollPeriod.update.mockResolvedValue(saved);

    await service.approve('period', actor);

    expect(earnings.moveUncounted).toHaveBeenCalledWith(saved, 'Europe/Minsk');
    expect(tx.payrollPeriod.update.mock.invocationCallOrder[0]).toBeLessThan(
      earnings.moveUncounted.mock.invocationCallOrder[0],
    );
    expect(events.publish).toHaveBeenCalledTimes(1);
  });
});
