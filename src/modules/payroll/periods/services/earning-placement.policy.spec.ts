import { PayrollPeriodStatus } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { EarningPlacementPolicy } from './earning-placement.policy.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

type Period = { start: string; end: string; status: PayrollPeriodStatus };

/** A tx whose raw period query answers from the given periods. */
function txWith(periods: Period[]) {
  return {
    $queryRaw: vi.fn((_strings: TemplateStringsArray, ...values: unknown[]) => {
      const date = values[1] as string;
      return Promise.resolve(
        periods
          .filter((period) => period.start <= date && period.end >= date)
          .map((period) => ({ status: period.status, endDate: day(period.end) })),
      );
    }),
  };
}

describe('EarningPlacementPolicy', () => {
  const policy = new EarningPlacementPolicy(testDb());
  const changedAt = new Date('2026-12-03T09:00:00.000Z');

  it('keeps a row of an open day on it', async () => {
    const tx = txWith([
      { start: '2026-11-01', end: '2026-11-30', status: PayrollPeriodStatus.CALCULATED },
    ]);
    await expect(
      inTransaction(tx, () =>
        policy.place(
          'location-1',
          'Europe/Minsk',
          day('2026-11-28'),
          changedAt,
        ),
      ),
    ).resolves.toEqual({ earnedOn: day('2026-11-28'), correctsEarnedOn: null });
  });

  it('moves a row of a closed day to the day of the change', async () => {
    const tx = txWith([
      { start: '2026-11-01', end: '2026-11-30', status: PayrollPeriodStatus.APPROVED },
    ]);
    await expect(
      inTransaction(tx, () =>
        policy.place(
          'location-1',
          'Europe/Minsk',
          day('2026-11-28'),
          changedAt,
        ),
      ),
    ).resolves.toEqual({
      earnedOn: day('2026-12-03'),
      correctsEarnedOn: day('2026-11-28'),
    });
  });

  it('skips closed periods after the change to the first open day', async () => {
    const tx = txWith([
      { start: '2026-11-01', end: '2026-11-30', status: PayrollPeriodStatus.PAID },
      { start: '2026-12-01', end: '2026-12-15', status: PayrollPeriodStatus.APPROVED },
    ]);
    await expect(
      inTransaction(tx, () =>
        policy.place(
          'location-1',
          'Europe/Minsk',
          day('2026-11-28'),
          changedAt,
        ),
      ),
    ).resolves.toEqual({
      earnedOn: day('2026-12-16'),
      correctsEarnedOn: day('2026-11-28'),
    });
  });

  it('takes the day of the change in the location time zone', async () => {
    const tx = txWith([
      { start: '2026-11-01', end: '2026-11-30', status: PayrollPeriodStatus.PAID },
    ]);
    // 23:30 UTC on 30 November is 1 December in Minsk.
    await expect(
      inTransaction(tx, () =>
        policy.place(
          'location-1',
          'Europe/Minsk',
          day('2026-11-28'),
          new Date('2026-11-30T23:30:00.000Z'),
        ),
      ),
    ).resolves.toEqual({
      earnedOn: day('2026-12-01'),
      correctsEarnedOn: day('2026-11-28'),
    });
  });
});
