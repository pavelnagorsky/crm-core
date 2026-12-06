import { Client, Prisma } from '@prisma/client';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { ClientSearchOrderBy } from '../../enums/client-search-order-by.enum.js';
import { ClientsService } from '../../services/clients.service.js';
import { ClientsExportService } from './clients-export.service.js';

const labels = {
  sheet: 'Клиенты',
  firstName: 'Имя',
  lastName: 'Фамилия',
  phone: 'Телефон',
  email: 'Email',
  birthDate: 'Дата рождения',
  gender: 'Пол',
  notes: 'Заметки',
  genderMale: 'Мужской',
  genderFemale: 'Женский',
  acquisitionSource: 'Источник привлечения',
  servicesDiscountPercent: 'Скидка на услуги, %',
  productsDiscountPercent: 'Скидка на товары, %',
};

function client(overrides: Partial<Client> = {}): Client {
  return {
    id: 'client-1',
    brandId: 'business-1',
    userId: null,
    firstName: 'Анна',
    lastName: 'Иванова',
    phone: '+375291112233',
    email: 'anna@example.com',
    birthDate: new Date('1990-02-01T00:00:00.000Z'),
    gender: 'FEMALE',
    notes: 'постоянный клиент',
    bannedAt: null,
    banReason: null,
    acquisitionSource: null,
    acquisitionSourceDetail: null,
    acquisitionSourceFromBooking: false,
    acquisitionBookingId: null,
    acquiredAt: null,
    importedAt: null,
    servicesDiscountPercent: null,
    productsDiscountPercent: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  };
}

describe('ClientsExportService', () => {
  const clients = {
    exportPage: vi.fn<ClientsService['exportPage']>(),
  };
  const locale = {
    get: vi.fn<LocaleService['get']>(),
  };
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new ClientsExportService(
    clients as unknown as ClientsService,
    locale as unknown as LocaleService,
    exports,
  );

  beforeEach(() => {
    clients.exportPage.mockReset();
    locale.get.mockReset();
    locale.get.mockReturnValue({
      documents: { clients: labels },
      trafficSource: { OFFLINE: 'Офлайн-реклама', VK: 'ВКонтакте' },
    } as unknown as ReturnType<LocaleService['get']>);
  });

  it('exports every client matching the table search and order, page by page', async () => {
    const pages = fixturePages([
      client({
        acquisitionSource: 'OFFLINE',
        acquisitionSourceDetail: 'листовки',
      }),
      client({
        id: 'client-2',
        acquisitionSource: 'VK',
        gender: 'OTHER',
        email: null,
        birthDate: null,
        notes: null,
      }),
      client({
        id: 'client-3',
        firstName: 'Олег',
        lastName: 'Петров',
        gender: 'MALE',
        servicesDiscountPercent: new Prisma.Decimal('10'),
        productsDiscountPercent: new Prisma.Decimal('5.5'),
      }),
    ]);
    clients.exportPage.mockImplementation(async (_, __, after, take) =>
      pages(after, take),
    );

    const file = await service.stream('business-1', {
      search: 'анна',
      orderBy: ClientSearchOrderBy.LAST_NAME,
      orderDirection: OrderDirection.ASC,
    });

    const filter = {
      search: 'анна',
      orderBy: ClientSearchOrderBy.LAST_NAME,
      orderDirection: OrderDirection.ASC,
    };
    expect(file.filename).toMatch(/^clients-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(await readExportTable(file)).toEqual([
      [
        'Имя',
        'Фамилия',
        'Телефон',
        'Email',
        'Дата рождения',
        'Пол',
        'Заметки',
        'Источник привлечения',
        'Скидка на услуги, %',
        'Скидка на товары, %',
      ],
      [
        'Анна',
        'Иванова',
        '+375291112233',
        'anna@example.com',
        '1990-02-01',
        'Женский',
        'постоянный клиент',
        'Офлайн-реклама: листовки',
        '',
        '',
      ],
      [
        'Анна',
        'Иванова',
        '+375291112233',
        '',
        '',
        'OTHER',
        '',
        'ВКонтакте',
        '',
        '',
      ],
      [
        'Олег',
        'Петров',
        '+375291112233',
        'anna@example.com',
        '1990-02-01',
        'Мужской',
        'постоянный клиент',
        '',
        '10',
        '5.5',
      ],
    ]);
    expect(clients.exportPage.mock.calls).toEqual([
      ['business-1', filter, null, 2],
      ['business-1', filter, expect.objectContaining({ id: 'client-2' }), 2],
    ]);
  });
});
