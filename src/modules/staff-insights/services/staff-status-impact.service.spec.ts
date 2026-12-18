import { StaffStatusImpactService } from './staff-status-impact.service.js';

function setup(
  options: { userId?: string | null; limit?: number | null } = {},
) {
  const staff = {
    findWithServiceCountInLocation: vi.fn().mockResolvedValue({
      id: 'staff-1',
      userId: options.userId === undefined ? 'user-1' : options.userId,
    }),
    countActiveSeats: vi.fn().mockResolvedValue(4),
  };
  const locations = {
    getBookingSettings: vi
      .fn()
      .mockResolvedValue({ brandId: 'brand-1', timezone: 'Europe/Minsk' }),
  };
  const access = { keepsManagementRole: vi.fn().mockResolvedValue(false) };
  const billing = {
    usageLimit: vi
      .fn()
      .mockResolvedValue(options.limit === undefined ? 5 : options.limit),
  };
  const bookings = {
    countFuture: vi.fn().mockResolvedValue(6),
    hasHistory: vi.fn().mockResolvedValue(false),
  };
  const payroll = { staffHasHistory: vi.fn().mockResolvedValue(false) };
  const sales = { hasSales: vi.fn().mockResolvedValue(false) };
  const loyalty = { hasSold: vi.fn().mockResolvedValue(false) };
  const reviews = { staffHasReviews: vi.fn().mockResolvedValue(false) };
  const service = new StaffStatusImpactService(
    staff as never,
    locations as never,
    access as never,
    billing as never,
    bookings as never,
    payroll as never,
    sales as never,
    loyalty as never,
    reviews as never,
    staff as never,
  );
  return {
    service,
    staff,
    access,
    billing,
    bookings,
    payroll,
    sales,
    loyalty,
    reviews,
  };
}

const NOW = new Date('2026-12-09T08:00:00Z');

describe('StaffStatusImpactService', () => {
  it('counts future visits, names the first removed shift day and the login', async () => {
    const { service, bookings } = setup();
    const impact = await service.get('loc-1', 'staff-1', NOW);
    expect(bookings.countFuture).toHaveBeenCalledWith('staff-1', NOW);
    expect(impact).toEqual({
      futureBookings: 6,
      shiftsRemovedFrom: '2026-12-10',
      hasLogin: true,
      keepsOwnerOrAdminRole: false,
      deletable: true,
      seats: { used: 4, limit: 5 },
    });
  });

  it('has no login and does not ask about roles for a member without an account', async () => {
    const { service, access } = setup({ userId: null });
    const impact = await service.get('loc-1', 'staff-1', NOW);
    expect(impact.hasLogin).toBe(false);
    expect(impact.keepsOwnerOrAdminRole).toBe(false);
    expect(access.keepsManagementRole).not.toHaveBeenCalled();
  });

  it('keeps an owner or manager role', async () => {
    const { service, access } = setup();
    access.keepsManagementRole.mockResolvedValue(true);
    expect(
      (await service.get('loc-1', 'staff-1', NOW)).keepsOwnerOrAdminRole,
    ).toBe(true);
    expect(access.keepsManagementRole).toHaveBeenCalledWith(
      'brand-1',
      'loc-1',
      'user-1',
    );
  });

  it.each([
    ['visits', 'bookings', 'hasHistory'],
    ['earnings or payroll results', 'payroll', 'staffHasHistory'],
    ['product sales', 'sales', 'hasSales'],
    ['sold certificates or abonements', 'loyalty', 'hasSold'],
    ['reviews', 'reviews', 'staffHasReviews'],
  ] as const)('is not deletable with %s', async (_name, owner, method) => {
    const mocks = setup();
    (mocks[owner] as unknown as Record<string, ReturnType<typeof vi.fn>>)[
      method
    ].mockResolvedValue(true);
    expect((await mocks.service.get('loc-1', 'staff-1', NOW)).deletable).toBe(
      false,
    );
  });

  it('has no seats when the plan has no limit', async () => {
    const { service, staff } = setup({ limit: null });
    expect((await service.get('loc-1', 'staff-1', NOW)).seats).toBeNull();
    expect(staff.countActiveSeats).not.toHaveBeenCalled();
  });
});
