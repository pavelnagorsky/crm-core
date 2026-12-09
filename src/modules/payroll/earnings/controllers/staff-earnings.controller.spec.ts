import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { tokenPayload } from '../../../auth/testing/factories/token-payload.factory.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { StaffEarningsController } from './staff-earnings.controller.js';

describe('Own earnings API', () => {
  const earnings = { search: vi.fn() };
  const summaries = { summary: vi.fn(), results: vi.fn() };
  const staff = {
    resolveOwnProfile: vi.fn().mockResolvedValue({ id: 'anna' }),
  };
  const controller = new StaffEarningsController(
    earnings as never,
    new StaffAccessService(staff as never),
    summaries as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    earnings.search.mockResolvedValue({ items: [], totalItems: 0 });
    summaries.summary.mockResolvedValue({
      accrued: {
        total: new Prisma.Decimal('482.4'),
        currency: 'BYN',
        count: 3,
        outsidePeriodCount: 2,
      },
      lastPaid: null,
    });
    summaries.results.mockResolvedValue({ items: [], totalItems: 0 });
  });

  it('forces own earnings despite caller staff ID', async () => {
    const dto = { page: 1, pageSize: 10, staffId: 'boris' };
    await controller.search('location-1', dto, tokenPayload('STAFF'));
    expect(earnings.search).toHaveBeenCalledWith('location-1', {
      ...dto,
      staffId: 'anna',
    });
  });

  it('rejects another employee earnings endpoint before querying earnings', async () => {
    await expect(
      controller.listForStaff(
        'location-1',
        'boris',
        { page: 1, pageSize: 10 },
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(earnings.search).not.toHaveBeenCalled();
  });

  it('keeps manager filters unrestricted', async () => {
    const dto = { page: 1, pageSize: 10, staffId: 'boris' };
    await controller.search('location-1', dto, tokenPayload('MANAGER'));
    expect(earnings.search).toHaveBeenCalledWith('location-1', dto);
    expect(staff.resolveOwnProfile).not.toHaveBeenCalled();
  });

  it('shows the pay summary of the master themselves, not of a colleague', async () => {
    const dto = { from: '2026-12-01', to: '2026-12-06' };
    const own = await controller.summary(
      'location-1',
      'anna',
      dto,
      tokenPayload('STAFF'),
    );
    expect(summaries.summary).toHaveBeenCalledWith(
      'location-1',
      'anna',
      '2026-12-01',
      '2026-12-06',
    );
    expect(own.responseValue?.accrued).toEqual({
      total: '482.40',
      currency: 'BYN',
      count: 3,
      outsidePeriodCount: 2,
    });
    expect(own.responseValue?.lastPaid).toBeNull();
    summaries.summary.mockClear();
    await expect(
      controller.summary('location-1', 'boris', dto, tokenPayload('STAFF')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(summaries.summary).not.toHaveBeenCalled();
  });

  it('lets a manager read the pay results of any master, paged', async () => {
    summaries.results.mockResolvedValue({ items: [], totalItems: 7 });
    const result = await controller.results(
      'location-1',
      'boris',
      { page: 2, pageSize: 5 } as never,
      tokenPayload('MANAGER'),
    );
    expect(summaries.results).toHaveBeenCalledWith(
      'location-1',
      'boris',
      2,
      5,
      undefined,
    );
    expect(result.responseValue?.totalPages).toBe(2);
    await expect(
      controller.results(
        'location-1',
        'boris',
        { page: 1, pageSize: 5 } as never,
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
