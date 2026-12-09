import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { StaffPayrollSummaryService } from './staff-payroll-summary.service.js';

const d = (value: string) => new Prisma.Decimal(value);
const day = (value: string) => new Date(`${value}T00:00:00Z`);

function setup() {
  const earnings = { dayTotals: vi.fn() };
  const periods = {
    listCoveringRanges: vi.fn().mockResolvedValue([]),
    lastPaidFor: vi.fn().mockResolvedValue(null),
    searchResultsForStaff: vi.fn(),
  };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ currency: 'BYN' }),
  };
  const service = new StaffPayrollSummaryService(
    earnings as never,
    periods as never,
    locations as never,
  );
  return { service, earnings, periods };
}

describe('StaffPayrollSummaryService', () => {
  it('sums the range and counts the earnings on days no period covers', async () => {
    const { service, earnings, periods } = setup();
    earnings.dayTotals.mockResolvedValue([
      { day: '2026-12-01', total: d('100.10'), count: 2 },
      { day: '2026-12-03', total: d('300.20'), count: 3 },
      { day: '2026-12-06', total: d('82.10'), count: 1 },
    ]);
    // A period covers 1-3 December only.
    periods.listCoveringRanges.mockResolvedValue([
      { startDate: day('2026-11-20'), endDate: day('2026-12-03') },
    ]);

    const summary = await service.summary(
      'loc-1',
      'staff-1',
      '2026-12-01',
      '2026-12-06',
    );

    expect(earnings.dayTotals).toHaveBeenCalledWith(
      'loc-1',
      'staff-1',
      day('2026-12-01'),
      day('2026-12-06'),
    );
    expect(summary.accrued.total.toFixed(2)).toBe('482.40');
    expect(summary.accrued).toMatchObject({
      currency: 'BYN',
      count: 6,
      outsidePeriodCount: 1,
    });
    expect(summary.lastPaid).toBeNull();
  });

  it('returns zero for a range without earnings', async () => {
    const { service, earnings } = setup();
    earnings.dayTotals.mockResolvedValue([]);
    const summary = await service.summary(
      'loc-1',
      'staff-1',
      '2026-12-01',
      '2026-12-06',
    );
    expect(summary.accrued.total.toFixed(2)).toBe('0.00');
    expect(summary.accrued.count).toBe(0);
    expect(summary.accrued.outsidePeriodCount).toBe(0);
  });

  it('passes on the last paid period', async () => {
    const { service, earnings, periods } = setup();
    earnings.dayTotals.mockResolvedValue([]);
    const paid = {
      periodId: 'p1',
      name: 'November',
      startDate: day('2026-11-01'),
      endDate: day('2026-11-30'),
      paidAt: new Date('2026-12-02T10:00:00Z'),
      total: d('1200'),
    };
    periods.lastPaidFor.mockResolvedValue(paid);
    const summary = await service.summary(
      'loc-1',
      'staff-1',
      '2026-12-01',
      '2026-12-06',
    );
    expect(summary.lastPaid).toBe(paid);
    expect(periods.lastPaidFor).toHaveBeenCalledWith('loc-1', 'staff-1');
  });

  it('rejects a range that ends before it starts', async () => {
    const { service } = setup();
    await expect(
      service.summary('loc-1', 'staff-1', '2026-12-06', '2026-12-01'),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
      errorCode: ErrorCode.PAYROLL_PERIOD_DATES_INVALID.code,
    });
  });

  it('lists the results of one master, newest period first by default', async () => {
    const { service, periods } = setup();
    periods.searchResultsForStaff.mockResolvedValue({
      items: [],
      totalItems: 0,
    });
    await service.results('loc-1', 'staff-1', 2, 10);
    expect(periods.searchResultsForStaff).toHaveBeenCalledWith(
      'loc-1',
      'staff-1',
      2,
      10,
      OrderDirection.DESC,
    );
  });
});
