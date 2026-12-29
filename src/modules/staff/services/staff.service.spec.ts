import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { StaffResponseDto } from '../dto/staff-response.dto.js';
import { StaffSearchRequestDto } from '../dto/staff-search-request.dto.js';
import { StaffService } from './staff.service.js';
import { createBillingFacadeStub } from '../../billing/testing/billing-facade.stub.js';
import { StaffSeatsService } from './staff-seats.service.js';

describe('StaffService.search', () => {
  const findMany = vi.fn();
  const count = vi.fn();
  const service = new StaffService(
    testDb({
      staff: { findMany, count },
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    }),
    { publish: vi.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    { invalidate: vi.fn() } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );

  beforeEach(() => {
    findMany.mockReset();
    count.mockReset();
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
  });

  it('flags a staff member who owns no services', async () => {
    findMany.mockResolvedValue([
      {
        id: 'with-services',
        avatarFile: null,
        status: 'ACTIVE',
        _count: { staffServices: 1 },
        staffServices: [{ serviceId: 'service-1' }],
      },
      {
        id: 'without-services',
        avatarFile: null,
        status: 'ACTIVE',
        _count: { staffServices: 0 },
        staffServices: [],
      },
    ]);

    const { items } = await service.search('business-1', {
      page: 1,
      pageSize: 25,
    } as StaffSearchRequestDto);

    expect(findMany.mock.calls[0][0].include).toEqual({
      avatarFile: true,
      _count: { select: { staffServices: true } },
      staffServices: { select: { serviceId: true } },
    });
    const responses = items.map((item) => StaffResponseDto.fromEntity(item));
    expect(responses.map((item) => item.hasNoServices)).toEqual([false, true]);
    expect(responses.map((item) => item.serviceIds)).toEqual([
      ['service-1'],
      [],
    ]);
  });

  it('matches a single name token', async () => {
    await service.search('business-1', {
      page: 1,
      pageSize: 25,
      search: '  Мария  ',
    } as StaffSearchRequestDto);

    expect(findMany.mock.calls[0][0].where).toEqual({
      location: { deletedAt: null, brand: { deletedAt: null } },
      locationId: 'business-1',
      AND: [{ name: { contains: 'Мария', mode: 'insensitive' } }],
    });
  });

  it('matches first and last name in any order', async () => {
    await service.search('business-1', {
      page: 1,
      pageSize: 25,
      search: '  Ковалева   Мария  ',
    } as StaffSearchRequestDto);

    expect(findMany.mock.calls[0][0].where).toEqual({
      location: { deletedAt: null, brand: { deletedAt: null } },
      locationId: 'business-1',
      AND: [
        { name: { contains: 'Ковалева', mode: 'insensitive' } },
        { name: { contains: 'Мария', mode: 'insensitive' } },
      ],
    });
  });
});

describe('StaffService.matchActiveByNames', () => {
  const findMany = vi.fn();
  const service = new StaffService(
    testDb({ staff: { findMany } }),
    { publish: vi.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    { invalidate: vi.fn() } as never,
    new StaffSeatsService(testDb(), createBillingFacadeStub()),
  );

  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([
      { id: 's1', name: 'Алёна Петрова' },
      { id: 's2', name: 'Ольга' },
      { id: 's3', name: 'ОЛЬГА' },
    ]);
  });

  it('matches active staff of the location ignoring case, ё and spacing', async () => {
    const result = await service.matchActiveByNames('loc', [
      '  алена   петрова ',
      'Ольга',
      'Незнакомка',
    ]);

    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { locationId: 'loc', status: 'ACTIVE' },
    });
    expect(result.get('  алена   петрова ')).toEqual([
      { id: 's1', name: 'Алёна Петрова' },
    ]);
    expect(result.get('Ольга')?.map((staff) => staff.id)).toEqual(['s2', 's3']);
    expect(result.get('Незнакомка')).toEqual([]);
  });

  it('does not query without names', async () => {
    await expect(service.matchActiveByNames('loc', [])).resolves.toEqual(
      new Map(),
    );
    expect(findMany).not.toHaveBeenCalled();
  });
});
