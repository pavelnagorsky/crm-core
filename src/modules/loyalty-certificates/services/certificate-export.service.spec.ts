import { LoyaltyAccountStatus } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import { certificateRow, d } from '../testing/certificate.factory.js';
import { CertificateExportService } from './certificate-export.service.js';
import { CertificateReadService } from './certificate-read.service.js';

const NOW = new Date('2026-11-15T09:00:00Z');

describe('CertificateExportService', () => {
  const reads = { exportPage: vi.fn<CertificateReadService['exportPage']>() };
  const locale = new LocaleService();
  locale.onModuleInit();
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new CertificateExportService(
    reads as unknown as CertificateReadService,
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

  it('exports every certificate matching the list filters and order, page by page', async () => {
    const pages = fixturePages([
      certificateRow(),
      certificateRow({
        id: 'a2',
        code: 'P3R8ZT5',
        serialNumber: 125,
        name: 'Сертификат на 100',
        initialAmount: d('100.00'),
        balance: d('0.00'),
        status: LoyaltyAccountStatus.USED,
        validUntil: new Date('2027-06-10T00:00:00Z'),
        client: null,
      }),
      certificateRow({
        id: 'a3',
        code: 'Z9X2WQ4',
        serialNumber: 126,
        balance: d('12.50'),
        status: LoyaltyAccountStatus.VOIDED,
        issuedAt: new Date('2026-11-14T22:30:00Z'),
      }),
    ]);
    reads.exportPage.mockImplementation(async (_, __, ___, after, take) =>
      pages(after, take),
    );
    const filter = {
      search: 'анна',
      status: CertificateStatusFilter.ACTIVE,
      orderBy: CertificateOrderBy.BALANCE,
      orderDirection: OrderDirection.ASC,
    };

    const file = await service.file('brand', filter);

    expect(file.filename).toBe('certificates-2026-11-15.xlsx');
    expect(await readExportTable(file)).toEqual([
      [
        'Код',
        'Номер',
        'Название',
        'Статус',
        'Номинал',
        'Остаток',
        'Валюта',
        'Продан',
        'Действует до',
        'Филиал продажи',
        'Клиент',
        'Телефон клиента',
      ],
      [
        'K7M-4QX2',
        '124',
        'Подарок 50',
        'Действует',
        '50',
        '35',
        'BYN',
        '10.06.2026',
        '10.12.2026',
        'Центр',
        'Анна Смирнова',
        '+375291112233',
      ],
      [
        'P3R-8ZT5',
        '125',
        'Сертификат на 100',
        'Использован',
        '100',
        '0',
        'BYN',
        '10.06.2026',
        '10.06.2027',
        'Центр',
        '',
        '',
      ],
      [
        'Z9X-2WQ4',
        '126',
        'Подарок 50',
        'Аннулирован',
        '50',
        '12.5',
        'BYN',
        '15.11.2026',
        '10.12.2026',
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
