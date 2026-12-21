import { Prisma, StaffStatus } from '@prisma/client';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { ResourceInsightsService } from './resource-insights.service.js';

const card = (
  id: string,
  name: string,
  status: StaffStatus = StaffStatus.ACTIVE,
) => ({
  id,
  name,
  status,
});

function setup(firstDay: string | null = null) {
  const locations = {
    getLocale: vi
      .fn()
      .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  };
  const staff = {
    listInLocation: vi
      .fn()
      .mockResolvedValue([
        card('r1', 'Сауна 1'),
        card('r2', 'Сауна 2'),
        card('r3', 'Старый стол', StaffStatus.INACTIVE),
        card('r4', 'Бывший стол', StaffStatus.INACTIVE),
      ]),
  };
  const occupancy = {
    calculateRange: vi.fn().mockResolvedValue({
      result: {
        byStaff: {
          r1: { capacityMinutes: 600, bookedMinutes: 250, pct: 41.666 },
          r3: { capacityMinutes: 120, bookedMinutes: 120, pct: 100 },
        },
      },
    }),
  };
  const resources = {
    performance: vi.fn().mockResolvedValue([
      { staffId: 'r1', visits: 4, revenue: new Prisma.Decimal('120.5') },
      { staffId: 'r4', visits: 1, revenue: new Prisma.Decimal('10') },
    ]),
  };
  const service = new ResourceInsightsService(
    locations as never,
    staff as never,
    occupancy as never,
    resources as never,
    { firstDay: vi.fn().mockResolvedValue(firstDay) } as never,
  );
  return { service, staff, occupancy, resources };
}

describe('ResourceInsightsService', () => {
  it('the load starts on the first day with data, the money keeps the period', async () => {
    const { service, occupancy, resources } = setup('2026-12-05');
    await service.get('l1', '2026-12-01', '2026-12-07');
    expect(occupancy.calculateRange.mock.calls[0].slice(1, 3)).toEqual([
      '2026-12-05',
      '2026-12-07',
    ]);
    expect(resources.performance.mock.calls[0][0].from).toEqual(
      new Date('2026-11-30T21:00:00.000Z'),
    );
  });

  it('the report carries the rows, the period as instants and the locale', async () => {
    const { service } = setup();
    const report = await service.report('l1', '2026-12-01', '2026-12-07');
    expect(report.period).toEqual({
      from: '2026-11-30T21:00:00.000Z',
      to: '2026-12-07T21:00:00.000Z',
    });
    expect(report).toMatchObject({ timezone: 'Europe/Minsk', currency: 'BYN' });
    expect(report.items).toEqual(
      await service.get('l1', '2026-12-01', '2026-12-07'),
    );
  });

  it('reads the load with scope RESOURCES and the lines of resources', async () => {
    const { service, staff, occupancy, resources } = setup();
    await service.get('l1', '2026-12-01', '2026-12-07');
    expect(staff.listInLocation).toHaveBeenCalledWith('l1', StaffScope.RESOURCES);
    expect(occupancy.calculateRange).toHaveBeenCalledWith(
      'l1',
      '2026-12-01',
      '2026-12-07',
      undefined,
      StaffScope.RESOURCES,
    );
    const range = resources.performance.mock.calls[0][0];
    expect(range.locationIds).toEqual(['l1']);
    expect(range.to.getTime() - range.from.getTime()).toBe(7 * 24 * 3600_000);
  });

  it('gives minutes, rounded load, revenue and visits per resource', async () => {
    const { service } = setup();
    const items = await service.get('l1', '2026-12-01', '2026-12-07');
    expect(items[0]).toMatchObject({
      staffId: 'r1',
      name: 'Сауна 1',
      bookedMinutes: 250,
      openMinutes: 600,
      load: 42,
      visits: 4,
    });
    expect(items[0].revenue.toFixed(2)).toBe('120.50');
  });

  it('an idle active resource is a row of zeros', async () => {
    const { service } = setup();
    const items = await service.get('l1', '2026-12-01', '2026-12-07');
    expect(items[1]).toMatchObject({
      staffId: 'r2',
      bookedMinutes: 0,
      openMinutes: 0,
      load: 0,
      visits: 0,
    });
    expect(items[1].revenue.toFixed(2)).toBe('0.00');
  });

  it('keeps an inactive resource only when it worked in the period', async () => {
    const { service } = setup();
    const items = await service.get('l1', '2026-12-01', '2026-12-07');
    expect(items.map((item) => item.staffId)).toEqual(['r1', 'r2', 'r3', 'r4']);
    const { service: other, staff } = setup();
    staff.listInLocation.mockResolvedValue([
      card('r5', 'Пустой', StaffStatus.INACTIVE),
    ]);
    expect(await other.get('l1', '2026-12-01', '2026-12-07')).toEqual([]);
  });
});
