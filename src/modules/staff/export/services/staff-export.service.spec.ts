import { StaffStatus } from '@prisma/client';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffSearchOrderBy } from '../../enums/staff-search-order-by.enum.js';
import { StaffWithServiceCount } from '../../interfaces/staff-with-service-count.interface.js';
import { StaffService } from '../../services/staff.service.js';
import { StaffExportRequestDto } from '../dto/staff-export-request.dto.js';
import { StaffExportService } from './staff-export.service.js';

const common = {
  id: 'ID',
  name: 'Имя',
  roleTitle: 'Должность',
  email: 'Email',
  phone: 'Телефон',
  status: 'Статус',
  employmentType: 'Оформление',
  taxId: 'УНП',
  employeeNumber: 'Табельный номер',
  payoutMethod: 'Способ выплаты',
  createdAt: 'Создан',
};

function staff(overrides: Partial<StaffWithServiceCount> = {}): StaffWithServiceCount {
  return {
    id: 'staff-1',
    locationId: 'location-1',
    userId: null,
    avatarFileId: null,
    name: 'Мария Петрова',
    phone: '+375291112233',
    email: 'maria@example.com',
    roleTitle: 'Мастер',
    description: null,
    status: StaffStatus.ACTIVE,
    employmentType: 'SELF_EMPLOYED',
    taxId: '123456789',
    employeeNumber: '7',
    payoutMethod: 'CARD',
    payoutNote: null,
    priceLevelId: null,
    createdAt: new Date('2026-09-20T08:00:00Z'),
    updatedAt: new Date('2026-09-20T08:00:00Z'),
    avatarFile: null,
    _count: { staffServices: 0 },
    staffServices: [],
    ...overrides,
  } as StaffWithServiceCount;
}

describe('StaffExportService', () => {
  const staffService = { exportPage: vi.fn<StaffService['exportPage']>() };
  const locations = { getLocale: vi.fn<LocationService['getLocale']>() };
  const locale = { get: vi.fn<LocaleService['get']>() };
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new StaffExportService(
    staffService as unknown as StaffService,
    locations as unknown as LocationService,
    locale as unknown as LocaleService,
    exports,
  );

  beforeEach(() => {
    staffService.exportPage.mockReset();
    locations.getLocale.mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    });
    locale.get.mockReturnValue({
      documents: { common, staff: { sheet: 'Сотрудники' } },
      staffStatus: { ACTIVE: 'Работает', INACTIVE: 'Не работает' },
      employmentType: { SELF_EMPLOYED: 'Самозанятый' },
      payoutMethod: { CARD: 'На карту' },
    } as unknown as ReturnType<LocaleService['get']>);
  });

  it('exports every staff member matching the filters and order, page by page', async () => {
    const pages = fixturePages([
      staff(),
      staff({
        id: 'staff-2',
        name: 'Ольга',
        phone: null,
        email: null,
        roleTitle: null,
        status: StaffStatus.INACTIVE,
        employmentType: null,
        taxId: null,
        employeeNumber: null,
        payoutMethod: null,
        createdAt: new Date('2026-10-01T21:30:00Z'),
      }),
      staff({ id: 'staff-3', name: 'Елена', phone: '+375293334455' }),
    ]);
    staffService.exportPage.mockImplementation(async (_, __, after, take) =>
      pages(after, take),
    );
    const dto = Object.assign(new StaffExportRequestDto(), {
      search: 'а',
      status: undefined,
      orderBy: StaffSearchOrderBy.PHONE,
      orderDirection: OrderDirection.ASC,
    });

    const file = await service.stream('location-1', dto);

    expect(file.filename).toMatch(/^staff-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(await readExportTable(file)).toEqual([
      [
        'ID',
        'Имя',
        'Должность',
        'Email',
        'Телефон',
        'Статус',
        'Оформление',
        'УНП',
        'Табельный номер',
        'Способ выплаты',
        'Создан',
      ],
      [
        'staff-1',
        'Мария Петрова',
        'Мастер',
        'maria@example.com',
        '+375291112233',
        'Работает',
        'Самозанятый',
        '123456789',
        '7',
        'На карту',
        '20.09.2026 11:00',
      ],
      ['staff-2', 'Ольга', '', '', '', 'Не работает', '', '', '', '', '02.10.2026 00:30'],
      [
        'staff-3',
        'Елена',
        'Мастер',
        'maria@example.com',
        '+375293334455',
        'Работает',
        'Самозанятый',
        '123456789',
        '7',
        'На карту',
        '20.09.2026 11:00',
      ],
    ]);
    expect(staffService.exportPage.mock.calls).toEqual([
      ['location-1', dto, null, 2],
      ['location-1', dto, expect.objectContaining({ id: 'staff-2' }), 2],
    ]);
  });
});
