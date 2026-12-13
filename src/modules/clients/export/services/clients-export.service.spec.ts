import { Client, ClientActivity, Prisma } from '@prisma/client';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import { readExportTable } from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientActivitySegment } from '../../enums/client-activity-segment.enum.js';
import { ClientSearchOrderBy } from '../../enums/client-search-order-by.enum.js';
import { ClientSegment } from '../../enums/client-segment.enum.js';
import { ClientListEntry } from '../../interfaces/client-list-entry.interface.js';
import { ClientListService } from '../../services/client-list.service.js';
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
  visitsCount: 'Визиты',
  lastVisitAt: 'Последний визит',
  lastStaffName: 'Последний мастер',
  nextBookingAt: 'Следующая запись',
  spend: 'Потрачено',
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
    birthMonthDay: 201,
    gender: 'FEMALE',
    notes: 'постоянный клиент',
    bannedAt: null,
    banReason: null,
    mailingsOptOutAt: null,
    acquisitionSource: null,
    acquisitionSourceDetail: null,
    acquisitionSourceFromBooking: false,
    acquisitionBookingId: null,
    acquiredAt: null,
    importedAt: null,
    servicesDiscountPercent: null,
    productsDiscountPercent: null,
    referredById: null,
    referredAt: null,
    referralRewardState: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  };
}

function activity(clientId: string): ClientActivity {
  return {
    clientId,
    brandId: 'business-1',
    visitsCount: 4,
    firstVisitAt: new Date('2026-01-10T09:00:00.000Z'),
    lastVisitAt: new Date('2026-11-20T09:00:00.000Z'),
    firstVisitDay: new Date('2026-01-10T00:00:00.000Z'),
    lastVisitDay: new Date('2026-11-20T00:00:00.000Z'),
    lastVisitLocationId: 'location-1',
    lastStaffId: 'staff-1',
    lastStaffName: 'Ольга',
    favouriteStaffId: 'staff-1',
    avgIntervalDays: 104,
    sleepingFrom: null,
    goneFrom: null,
    nextBookingAt: new Date('2026-12-10T12:30:00.000Z'),
    nextBookingId: 'booking-1',
    nextBookingLocationId: 'location-1',
    syncedAt: new Date('2026-12-08T00:00:00.000Z'),
  };
}

function entry(
  base: Client,
  withActivity = false,
  spend: string | null = null,
): ClientListEntry {
  return {
    client: base,
    activity: withActivity ? activity(base.id) : null,
    spend:
      spend === null
        ? null
        : {
            clientId: base.id,
            currency: 'BYN',
            total: new Prisma.Decimal(spend),
          },
    segment: withActivity
      ? ClientActivitySegment.REGULAR
      : ClientActivitySegment.NO_VISITS,
    sortKey: base.lastName,
  };
}

describe('ClientsExportService', () => {
  const list = { exportPage: vi.fn<ClientListService['exportPage']>() };
  const locations = {
    getLocalesByIds: vi.fn<LocationService['getLocalesByIds']>(),
  };
  const locale = { get: vi.fn<LocaleService['get']>() };
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new ClientsExportService(
    list as unknown as ClientListService,
    locations as unknown as LocationService,
    locale as unknown as LocaleService,
    exports,
  );

  beforeEach(() => {
    list.exportPage.mockReset();
    locations.getLocalesByIds.mockReset();
    locations.getLocalesByIds.mockResolvedValue(
      new Map([['location-1', { timezone: 'Europe/Minsk', currency: 'BYN' }]]),
    );
    locale.get.mockReset();
    locale.get.mockReturnValue({
      documents: { clients: labels },
      trafficSource: { OFFLINE: 'Офлайн-реклама', VK: 'ВКонтакте' },
    } as unknown as ReturnType<LocaleService['get']>);
  });

  it('exports every client of the list filters and order, page by page, with the activity columns', async () => {
    const entries = [
      entry(
        client({
          acquisitionSource: 'OFFLINE',
          acquisitionSourceDetail: 'листовки',
        }),
        true,
        '120.5',
      ),
      entry(
        client({
          id: 'client-2',
          acquisitionSource: 'VK',
          gender: 'OTHER',
          email: null,
          birthDate: null,
          birthMonthDay: null,
          notes: null,
        }),
      ),
      entry(
        client({
          id: 'client-3',
          firstName: 'Олег',
          lastName: 'Петров',
          gender: 'MALE',
          servicesDiscountPercent: new Prisma.Decimal('10'),
          productsDiscountPercent: new Prisma.Decimal('5.5'),
        }),
      ),
    ];
    list.exportPage.mockImplementation(async (_brandId, _filter, after, take) => {
      const start = after
        ? entries.findIndex((item) => item.client.id === after.client.id) + 1
        : 0;
      return entries.slice(start, start + take);
    });
    const filter = {
      search: 'анна',
      segment: ClientSegment.REGULAR,
      today: '2026-12-08',
      currency: 'BYN',
      orderBy: ClientSearchOrderBy.LAST_NAME,
      orderDirection: OrderDirection.ASC,
    };

    const file = await service.stream('business-1', filter);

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
        'Визиты',
        'Последний визит',
        'Последний мастер',
        'Следующая запись',
        'Потрачено, BYN',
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
        '4',
        '20.11.2026 12:00',
        'Ольга',
        '10.12.2026 15:30',
        '120.50',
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
        '0',
        '',
        '',
        '',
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
        '0',
        '',
        '',
        '',
        '',
        '',
        '10',
        '5.5',
      ],
    ]);
    expect(list.exportPage.mock.calls).toEqual([
      ['business-1', filter, null, 2],
      [
        'business-1',
        filter,
        expect.objectContaining({
          client: expect.objectContaining({ id: 'client-2' }),
        }),
        2,
      ],
    ]);
  });
});
