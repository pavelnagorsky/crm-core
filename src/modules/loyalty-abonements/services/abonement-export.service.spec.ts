import { LoyaltyAccountStatus } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../shared/export/export.service.js';
import { readExportTable } from '../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { AbonementOrderBy } from '../enums/abonement-order-by.enum.js';
import { AbonementStatusFilter } from '../enums/abonement-status-filter.enum.js';
import { AbonementRow } from '../interfaces/abonement-row.interface.js';
import { abonementRow, d } from '../testing/abonement.factory.js';
import { AbonementExportService } from './abonement-export.service.js';
import { AbonementReadService } from './abonement-read.service.js';

const NOW = new Date('2026-12-05T09:00:00Z');

describe('AbonementExportService', () => {
  const reads = { exportPage: vi.fn<AbonementReadService['exportPage']>() };
  const locale = new LocaleService();
  locale.onModuleInit();
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new AbonementExportService(
    reads as unknown as AbonementReadService,
    locale,
    exports,
  );

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    reads.exportPage.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exports every abonement matching the list filters and order, page by page', async () => {
    const rows: AbonementRow[] = [
      abonementRow(),
      abonementRow({
        id: 'a2',
        serialNumber: 32,
        status: LoyaltyAccountStatus.USED,
        balance: d('0'),
        client: null,
      }),
      abonementRow({
        id: 'a3',
        serialNumber: 33,
        validUntil: new Date('2026-12-12T00:00:00Z'),
      }),
    ];
    // Each page brings the reserve of its own abonements.
    const reserves = [new Map([['k1', 2]]), new Map<string, number>()];
    reads.exportPage.mockImplementation(async (_, __, now, after, take) => {
      const start = after ? rows.findIndex((row) => row.id === after.id) + 1 : 0;
      const reserved = reserves[start === 0 ? 0 : 1];
      return rows.slice(start, start + take).map((row) => ({ row, reserved, now }));
    });
    const filter = {
      search: 'анна',
      status: AbonementStatusFilter.ACTIVE,
      orderBy: AbonementOrderBy.VALID_UNTIL,
      orderDirection: OrderDirection.ASC,
    };

    const file = await service.file('brand', filter);

    expect(file.filename).toBe('abonements-2026-12-05.xlsx');
    expect(await readExportTable(file)).toEqual([
      [
        'Номер',
        'Название',
        'Статус',
        'Визитов',
        'Осталось',
        'В резерве',
        'Цена',
        'Валюта',
        'Продан',
        'Начало срока',
        'Действует до',
        'Филиал продажи',
        'Клиент',
        'Телефон клиента',
      ],
      [
        '31',
        'Массаж спины ×10',
        'Активен',
        '10',
        '10',
        '2',
        '450',
        'BYN',
        '01.12.2026',
        '01.12.2026',
        '30.01.2027',
        'Центр',
        'Анна Смирнова',
        '+375291112233',
      ],
      [
        '32',
        'Массаж спины ×10',
        'Использован',
        '10',
        '0',
        '0',
        '450',
        'BYN',
        '01.12.2026',
        '01.12.2026',
        '30.01.2027',
        'Центр',
        '',
        '',
      ],
      [
        '33',
        'Массаж спины ×10',
        'Истекает',
        '10',
        '10',
        '0',
        '450',
        'BYN',
        '01.12.2026',
        '01.12.2026',
        '12.12.2026',
        'Центр',
        'Анна Смирнова',
        '+375291112233',
      ],
    ]);
    expect(reads.exportPage.mock.calls).toEqual([
      ['brand', filter, NOW, null, 2],
      ['brand', filter, NOW, expect.objectContaining({ id: 'a2' }), 2],
    ]);
  });
});
