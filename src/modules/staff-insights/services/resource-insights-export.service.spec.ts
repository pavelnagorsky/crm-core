import { Prisma } from '@prisma/client';
import { ResourceInsightsExportService } from './resource-insights-export.service.js';

describe('ResourceInsightsExportService', () => {
  it('writes one sheet «Ресурсы» with the rows of the screen', async () => {
    const insights = {
      get: vi.fn().mockResolvedValue([
        {
          staffId: 'r1',
          name: 'Сауна 1',
          bookedMinutes: 250,
          openMinutes: 600,
          load: 42,
          revenue: new Prisma.Decimal('120.5'),
          visits: 4,
        },
      ]),
    };
    const locations = {
      getLocale: vi
        .fn()
        .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
    };
    const table = vi.fn().mockResolvedValue({ filename: 'x.xlsx' });
    const service = new ResourceInsightsExportService(
      insights as never,
      locations as never,
      { table } as never,
    );
    await service.stream('l1', '2026-12-01', '2026-12-07');
    const options = table.mock.calls[0][0];
    expect(options.sheet).toBe('Ресурсы');
    expect(options.columns.map((column: { header: string }) => column.header))
      .toEqual([
        'Ресурс',
        'Загрузка, %',
        'Занято, мин',
        'Открыто, мин',
        'Выручка, BYN',
        'Визиты',
      ]);
    const items = await options.page(null, 100);
    expect(await options.page(items[0], 100)).toEqual([]);
    expect(options.mapRows(items)).toEqual([
      {
        name: 'Сауна 1',
        load: 42,
        bookedMinutes: 250,
        openMinutes: 600,
        revenue: '120.50',
        visits: 4,
      },
    ]);
  });
});
