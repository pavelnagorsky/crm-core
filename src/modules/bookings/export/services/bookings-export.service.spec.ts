import { BookingChannel, BookingStatus, Prisma } from '@prisma/client';
import { booking as bookingFixture } from '../../testing/factories/booking.factory.js';
import { bookingItemPrices } from '../../testing/factories/booking-item-prices.factory.js';
import { BookingFixtureOptions } from '../../testing/interfaces/booking-fixture-options.interface.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BookingsFacade } from '../../bookings.facade.js';
import { BookingReadService } from '../../services/read/booking-read.service.js';
import { BookingSearchOrderBy } from '../../enums/booking-search-order-by.enum.js';
import { BookingStatus as BookingStatusFilter } from '../../enums/booking-status.enum.js';
import { BookingChannel as BookingChannelFilter } from '../../enums/booking-channel.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BookingsExportService } from './bookings-export.service.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';

const labels = {
  sheet: 'Записи',
  startAt: 'Начало',
  endAt: 'Конец',
  status: 'Статус',
  channel: 'Канал',
  trafficSource: 'Источник',
  utmSource: 'UTM source',
  utmMedium: 'UTM medium',
  utmCampaign: 'UTM campaign',
  clientFirstName: 'Имя клиента',
  clientLastName: 'Фамилия клиента',
  clientPhone: 'Телефон клиента',
  clientEmail: 'Email клиента',
  serviceTitle: 'Услуга',
  serviceDuration: 'Длительность (мин)',
  price: 'Цена',
  staffName: 'Сотрудник',
  notes: 'Заметки клиента',
  internalNotes: 'Внутренние заметки',
  cancellationReason: 'Причина отмены',
  createdAt: 'Создана',
};

const bookingStatus = {
  CONFIRMED: 'Подтверждено',
  CANCELLED: 'Отменено',
};

const bookingChannel = {
  MANUAL: 'Вручную',
  WIDGET: 'Виджет',
};

const trafficSource = {
  PHONE_CALL: 'Звонок',
  PAID_ADS: 'Платная реклама',
};

function booking(overrides: BookingFixtureOptions = {}): BookingWithItems {
  return bookingFixture({
    locationId: 'business-1',
    clientId: 'client-1',
    clientFirstName: 'Анна',
    clientLastName: 'Иванова',
    clientPhone: '+375291112233',
    clientEmail: 'anna@example.com',
    notes: 'у окна',
    internalNotes: 'постоянный клиент',
    createdAt: new Date('2026-09-20T08:00:00Z'),
    updatedAt: new Date('2026-09-20T08:00:00Z'),
    ...overrides,
    item: {
      serviceId: 'service-1',
      staffId: 'staff-1',
      serviceTitle: 'Стрижка',
      staffName: 'Мария',
      ...overrides.item,
    },
  });
}

describe('BookingsExportService', () => {
  const bookings = {
    exportPage: vi.fn<BookingsFacade['exportPage']>(),
    findTrafficTouches: vi.fn<BookingReadService['findTrafficTouches']>(),
  };
  const locations = {
    getLocale: vi.fn<LocationService['getLocale']>(),
  };
  const locale = {
    get: vi.fn<LocaleService['get']>(),
  };
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new BookingsExportService(
    bookings as unknown as BookingsFacade,
    locations as unknown as LocationService,
    locale as unknown as LocaleService,
    exports,
    bookings as unknown as BookingReadService,
  );

  beforeEach(() => {
    bookings.exportPage.mockReset();
    bookings.findTrafficTouches.mockReset();
    bookings.findTrafficTouches.mockImplementation(async (ids) =>
      ids.includes('booking-2')
        ? new Map([
            [
              'booking-2',
              {
                bookingId: 'booking-2',
                utmSource: 'vk_ads',
                utmMedium: 'cpc',
                utmCampaign: 'spring',
                utmContent: null,
                utmTerm: null,
                referrerHost: null,
                clickIdType: null,
                clickId: null,
                touchedAt: null,
                createdAt: new Date(),
              },
            ],
          ])
        : new Map(),
    );
    locations.getLocale.mockReset();
    locations.getLocale.mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    });
    locale.get.mockReset();
    locale.get.mockReturnValue({
      documents: { bookings: labels },
      bookingStatus,
      bookingChannel,
      trafficSource,
    } as unknown as ReturnType<LocaleService['get']>);
  });

  it('exports every booking item matching the table filters and order, page by page', async () => {
    const twoServices = booking({
      id: 'booking-3',
      startAt: new Date('2026-10-01T07:00:00Z'),
      endAt: new Date('2026-10-01T09:00:00Z'),
    });
    twoServices.items.push({
      ...twoServices.items[0],
      id: 'booking-3-item-2',
      serviceTitle: 'Укладка',
      serviceDuration: 30,
      ...bookingItemPrices('30.00'),
      staffName: 'Ольга',
    });
    const pages = fixturePages([
      booking({
        startAt: new Date('2026-11-11T21:30:00Z'),
        endAt: new Date('2026-11-11T22:30:00Z'),
        trafficSource: 'PHONE_CALL',
      }),
      booking({
        id: 'booking-2',
        status: BookingStatus.CANCELLED,
        channel: BookingChannel.WIDGET,
        trafficSource: 'PAID_ADS',
        trafficSourceDetail: 'vk_ads',
        clientEmail: null,
        notes: null,
        internalNotes: null,
        cancellationReason: 'не смогу',
        item: { customPrice: new Prisma.Decimal('40.00') },
      }),
      twoServices,
    ]);
    bookings.exportPage.mockImplementation(async (_, __, after, take) =>
      pages(after, take),
    );
    const filter = {
      search: 'анна',
      status: BookingStatusFilter.CONFIRMED,
      staffIds: ['staff-1'],
      clientId: 'client-1',
      catalogItemIds: ['service-1'],
      startFrom: '2026-09-01T00:00:00.000Z',
      startTo: '2026-09-30T23:59:59.000Z',
      createdFrom: '2026-09-01T00:00:00.000Z',
      createdTo: '2026-09-30T23:59:59.000Z',
      startDateFrom: undefined,
      startDateTo: undefined,
      createdDateFrom: undefined,
      createdDateTo: undefined,
      channels: [BookingChannelFilter.WIDGET],
      trafficSources: [TrafficSource.PAID_ADS],
      trafficSourceNotSet: true,
      trafficSourceDetail: 'vk_ads',
      utmCampaign: 'spring',
      newClientsOnly: true,
      orderBy: BookingSearchOrderBy.START_AT,
      orderDirection: OrderDirection.ASC,
    };

    const file = await service.stream('business-1', filter);

    expect(locations.getLocale).toHaveBeenCalledWith('business-1');
    expect(file.filename).toMatch(/^bookings-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const client = ['Анна', 'Иванова', '+375291112233'];
    const created = '20.09.2026 11:00';
    expect(await readExportTable(file)).toEqual([
      [
        '№',
        'Начало',
        'Конец',
        'Статус',
        'Канал',
        'Источник',
        'UTM source',
        'UTM medium',
        'UTM campaign',
        'Имя клиента',
        'Фамилия клиента',
        'Телефон клиента',
        'Email клиента',
        'Услуга',
        'Длительность (мин)',
        'Цена',
        'Сотрудник',
        'Заметки клиента',
        'Внутренние заметки',
        'Причина отмены',
        'Создана',
      ],
      [
        '1',
        '12.11.2026 00:30',
        '12.11.2026 01:30',
        'Подтверждено',
        'Вручную',
        'Звонок',
        '',
        '',
        '',
        ...client,
        'anna@example.com',
        'Стрижка',
        '60',
        '50.00',
        'Мария',
        'у окна',
        'постоянный клиент',
        '',
        created,
      ],
      [
        '1',
        '24.09.2026 13:00',
        '24.09.2026 14:00',
        'Отменено',
        'Виджет',
        'Платная реклама: vk_ads',
        'vk_ads',
        'cpc',
        'spring',
        ...client,
        '',
        'Стрижка',
        '60',
        '40.00',
        'Мария',
        '',
        '',
        'не смогу',
        created,
      ],
      [
        '1',
        '01.10.2026 10:00',
        '01.10.2026 12:00',
        'Подтверждено',
        'Вручную',
        '',
        '',
        '',
        '',
        ...client,
        'anna@example.com',
        'Стрижка',
        '60',
        '50.00',
        'Мария',
        'у окна',
        'постоянный клиент',
        '',
        created,
      ],
      [
        '1',
        '01.10.2026 10:00',
        '01.10.2026 12:00',
        'Подтверждено',
        'Вручную',
        '',
        '',
        '',
        '',
        ...client,
        'anna@example.com',
        'Укладка',
        '30',
        '30.00',
        'Ольга',
        'у окна',
        'постоянный клиент',
        '',
        created,
      ],
    ]);
    expect(bookings.exportPage.mock.calls).toEqual([
      ['business-1', filter, null, 2],
      ['business-1', filter, expect.objectContaining({ id: 'booking-2' }), 2],
    ]);
    expect(bookings.findTrafficTouches.mock.calls).toEqual([
      [['booking-1', 'booking-2']],
      [['booking-3']],
    ]);
  });
});
