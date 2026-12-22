import { Prisma } from '@prisma/client';
import { BookingReportChannel } from '../../../../bookings/enums/booking-report-channel.enum.js';
import { LeadTimeBucket } from '../../../../bookings/enums/lead-time-bucket.enum.js';
import { MetricUnit } from '../../../../dashboard/enums/metric-unit.enum.js';
import { TrafficSource } from '../../../../booking-traffic/enums/traffic-source.enum.js';
import {
  BRAND,
  LOC_1,
  insightsContext,
  kpi,
  novemberRange,
  novemberRequest,
  plain,
  testLinks,
  withoutClientRead,
} from '../testing/insights-context.js';
import { BusinessRole } from '@prisma/client';
import { BookingsReportSection } from './bookings-report.section.js';
import { ClientsReportSection } from './clients-report.section.js';
import { LoyaltyReportSection } from './loyalty-report.section.js';
import { ProductsReportSection } from './products-report.section.js';
import { ServicesReportSection } from './services-report.section.js';
import { SourcesReportSection } from './sources-report.section.js';
import { StaffReportSection } from './staff-report.section.js';
import { WeekReportSection } from './week-report.section.js';

const d = (value: number) => new Prisma.Decimal(value);
const money = (value: number, previous: number | null = null) =>
  kpi(value, previous, MetricUnit.CURRENCY);
const pct = (value: number, previous: number | null = null) =>
  kpi(value, previous, MetricUnit.PERCENT);

/** A report service and factory pair: the service gives the range, the factory the screen DTO. */
function pair(dto: object) {
  return {
    report: { read: vi.fn(async () => ({ range: novemberRange() })) },
    factory: { build: vi.fn(() => ({ currency: 'BYN', ...dto })) },
  };
}

async function text(section: { read: (request: never) => Promise<string[]> }) {
  const lines = (await section.read(novemberRequest() as never)).map(plain);
  const all = lines.join('\n');
  expect(all).not.toMatch(/NaN|undefined|null|—|\d+[.,]\d{3,}/);
  return lines;
}

const movement = () => ({
  opening: d(0),
  sold: d(0),
  redeemed: d(0),
  expired: d(0),
  voided: d(0),
  refunded: d(0),
  closing: d(0),
});

describe('get_report sections', () => {
  it('week: earned, booked, the usual week and free time', async () => {
    const day = (
      date: string,
      earned: number,
      booked: number,
      freeMinutes = 0,
    ) => ({
      date,
      earned: d(earned),
      booked: d(booked),
      freeMinutes,
    });
    const week = {
      read: vi.fn(async () => ({
        currency: 'BYN',
        days: [
          day('2026-12-21', 500, 0),
          day('2026-12-22', 300, 200, 300),
          day('2026-12-23', 0, 400, 30),
          day('2026-12-24', 0, 0, 480),
          day('2026-12-25', 0, 0),
          day('2026-12-26', 0, 0),
          day('2026-12-27', 0, 0),
        ],
        usual: { amount: d(1600), weeks: 2 },
      })),
    };
    const lines = await text(new WeekReportSection(week as never, testLinks()));
    expect(lines).toContain(
      'Заработано: 800,00 BYN. Выручка дней по сегодня: услуги, товары, сертификаты и абонементы.',
    );
    expect(lines).toContain('Ожидаем за неделю: 1 400,00 BYN.');
    expect(lines).toContain(
      'Обычно 1 600,00 BYN: ожидаем на 200,00 BYN меньше. В среднем за 2 недели.',
    );
    expect(lines).toContain(
      'Вт, 22 декабря, сегодня: заработано 300,00 BYN, записано ещё 200,00 BYN.',
    );
    expect(lines).toContain('Чт, 24 декабря: записей пока нет.');
    expect(lines).toContain('Свободно у сотрудников: Вт 5 ч, Чт 8 ч.');
    expect(lines.at(-1)).toBe(
      `Проверить: https://klendo.by/app/locations/${LOC_1}`,
    );
  });

  it('bookings: statuses with shares, losses, channels, lead time, who misses visits', async () => {
    const tile = (value: number, previous: number, sharePct: number) => ({
      kpi: kpi(value, previous),
      sharePct,
    });
    const { report, factory } = pair({
      tiles: {
        total: kpi(400, 380),
        completed: tile(312, 325, 78),
        cancelled: tile(30, 25, 7.5),
        noShow: tile(11, 8, 2.8),
        lostRevenue: money(2310, 1800),
      },
      channels: {
        rows: [
          {
            channel: BookingReportChannel.PUBLIC_PAGE,
            count: 120,
            sharePct: 30,
            cancelPct: 5,
          },
          {
            channel: BookingReportChannel.WIDGET,
            count: 0,
            sharePct: 0,
            cancelPct: 0,
          },
        ],
        selfBookedPct: 30,
        onlineOffHoursPct: 12,
      },
      leadTime: {
        avgDays: 2.4,
        buckets: [
          {
            bucket: LeadTimeBucket.SAME_DAY,
            count: 40,
            sharePct: 10,
            cancelPct: 0,
          },
        ],
      },
      cancellations: { byClient: 20, bySalon: 10, lateCount: 6, noShow: 11 },
      noShowClients: [
        {
          clientId: 'c1',
          name: 'Анна',
          noShows: 2,
          cancellations: 0,
          bookings: 5,
          lastVisitAt: null,
        },
      ],
    });
    const lines = await text(
      new BookingsReportSection(report as never, factory as never, testLinks()),
    );
    expect(lines).toContain(
      'Завершены: 312, 78% записей, было 325. Клиент пришёл и визит закрыт.',
    );
    expect(lines).toContain(
      'Потери: 2 310,00 BYN, было 1 800,00 BYN, на 28% больше. Цена отменённых записей и неявок.',
    );
    expect(lines).toContain(
      'Как записываются: Страница записи - 120 (30%). Сами через страницу и виджет - 30%.',
    );
    expect(lines).toContain(
      'За сколько дней записываются: в среднем за 2,4 дня; в тот же день - 10%.',
    );
    expect(lines).toContain(
      'Не пришёл: Анна - 2 неявки из 5 записей [client_id=c1]',
    );
  });

  it('staff: salon numbers and a line per staff member with staff_id', async () => {
    const { report, factory } = pair({
      tiles: {
        avgOccupancyPct: pct(63, 71),
        repeatPct: pct(55, 50),
        newClients: kpi(20, 18),
        avgRating: 4.8,
        cancelNoShowPct: pct(9.5, 8),
      },
      totals: {
        revenue: 18420,
        revenueDeltaPct: -9,
        withoutStaffRevenue: 420,
        occupancyPct: 63,
        cancelNoShowPct: 9.5,
      },
      rows: [
        {
          staffId: 's1',
          name: 'Мария',
          revenue: 9000,
          revenueDeltaPct: 12.4,
          visits: 80,
          avgCheck: 112.5,
          occupancyPct: 70,
          newClients: 5,
          repeatPct: 60,
          cancelNoShowCount: 3,
          cancelNoShowPct: 3.6,
          rating: null,
        },
      ],
    });
    const lines = await text(
      new StaffReportSection(report as never, factory as never, testLinks()),
    );
    expect(lines).toContain(
      'Выручка салона: 18 420,00 BYN, на 9% меньше. Из неё без сотрудника - 420,00 BYN: товары без продавца, сертификаты и абонементы.',
    );
    expect(lines).toContain(
      'Рейтинг: 4,8. Средняя оценка сотрудников за всё время.',
    );
    expect(lines).toContain(
      'Мария: выручка 9 000,00 BYN (на 12% больше), визитов 80, средний чек 112,50 BYN, загрузка 70%, пришли впервые 5, пришли снова 60%, отмены и неявки 3 (3,6%) [staff_id=s1]',
    );
  });

  it('services: tiles, categories, services and the idle ones', async () => {
    const { report, factory } = pair({
      tiles: {
        servicesRevenue: money(15000, 16000),
        servicesCount: kpi(350, 360),
        avgPrice: money(42.86, 44.44),
        productsQty: kpi(12.5, 10),
        productsRevenue: money(900, 800),
        productsSharePct: pct(5.7, 4.8),
      },
      categories: [
        {
          categoryId: null,
          name: null,
          revenue: 15000,
          sharePct: 100,
          deltaPct: null,
        },
      ],
      services: [
        {
          serviceId: 'v1',
          title: 'Стрижка',
          categoryName: null,
          count: 200,
          revenue: 8000,
          avgPrice: 40,
          deltaPct: -5,
          discountedPct: 0,
        },
      ],
      idle: { days: 30, services: [{ serviceId: 'v9', title: 'Пилинг' }] },
    });
    const lines = await text(
      new ServicesReportSection(report as never, factory as never, testLinks()),
    );
    expect(lines).toContain(
      'Продано товаров: 12,5, было 10. Штуки за вычетом возвратов.',
    );
    expect(lines).toContain('Категории: Без категории - 15 000,00 BYN (100%).');
    expect(lines).toContain(
      'Стрижка: 200 раз, выручка 8 000,00 BYN (на 5% меньше), средняя цена 40,00 BYN [service_id=v1]',
    );
    expect(lines).toContain('Никто не записался за 30 дней: Пилинг.');
  });

  it('products: totals, profit and stock, no comparison', async () => {
    const { report, factory } = pair({
      rows: [
        {
          productId: 'p1',
          name: 'Шампунь',
          qty: 3,
          revenue: 90,
          profit: null,
          stock: 1.5,
          lowStock: true,
        },
      ],
      totals: { qty: 3, revenue: 90, profit: null },
    });
    const lines = await text(
      new ProductsReportSection(report as never, factory as never, testLinks()),
    );
    expect(lines.join('\n')).not.toMatch(/Сравниваем/);
    expect(lines).toContain(
      'Продано товаров: 3 на 90,00 BYN. За вычетом возвратов.',
    );
    expect(lines).toContain(
      'Шампунь: продано 3 на 90,00 BYN, прибыль не посчитать: нет цены закупки, остаток 1,5, заканчивается [product_id=p1]',
    );
  });

  it('clients: new and returning, the 60-day return, the best clients', async () => {
    const { report, factory } = pair({
      tiles: {
        clients: kpi(250, 240),
        newClients: kpi(40, 35),
        returningClients: kpi(210, 205),
        returnedPct: pct(45, 50),
        avgIntervalDays: kpi(24.5, 30, MetricUnit.DAYS),
      },
      topClients: [
        {
          clientId: 'c1',
          name: 'Анна',
          visits: 3,
          amount: 450,
          lastVisitAt: '2026-11-28T12:00:00Z',
          favouriteStaffName: 'Мария',
        },
      ],
    });
    const lines = await text(
      new ClientsReportSection(report as never, factory as never, testLinks()),
    );
    expect(lines).toContain(
      'Вернулись за 60 дней: 45%, было 50%. Кто пришёл впервые в прошлом периоде и пришёл снова за 60 дней.',
    );
    expect(lines).toContain(
      'Между визитами: 24,5 дня, было 30 дней. Сколько дней проходит между визитами.',
    );
    expect(lines).toContain(
      'Анна: 3 визита на 450,00 BYN, последний визит 28 ноября, чаще всего у сотрудника Мария [client_id=c1]',
    );
  });

  it('sources: tiles and a line per source with its Russian name', async () => {
    const tile = (value: number, previous: number) => ({
      kpi: kpi(value, previous),
      pct: null,
    });
    const { report, factory } = pair({
      tiles: {
        views: kpi(1000, 900),
        onlineBookings: tile(120, 100),
        came: tile(90, 80),
        newClients: tile(30, 25),
        onlineRevenue: { kpi: money(4000, 3500), pct: 20 },
      },
      sources: [
        {
          source: TrafficSource.INSTAGRAM,
          views: 600,
          bookings: 70,
          conversionPct: 11.7,
          came: 50,
          revenue: 2500,
          newClients: 20,
        },
      ],
      untaggedBookings: 1,
    });
    const locale = {
      get: () => ({ trafficSource: { INSTAGRAM: 'Instagram' } }),
    };
    const lines = await text(
      new SourcesReportSection(
        report as never,
        factory as never,
        locale as never,
        testLinks(),
      ),
    );
    expect(lines).toContain(
      'Instagram: просмотров 600, записей 70, из просмотров в запись 11,7%, пришли 50, выручка 2 500,00 BYN, новых клиентов 20.',
    );
    expect(lines).toContain(
      'Без метки источника: 1 запись - прямой заход или источник не указан.',
    );
  });

  it('loyalty: sold, used, burnt, owed and clients whose abonement ends soon', async () => {
    const analytics = {
      read: vi.fn(async () => ({
        range: novemberRange(),
        movement: {
          certificates: movement(),
          abonements: movement(),
          total: movement(),
        },
        redeemedHere: {
          certificate: { amount: d(0) },
          abonement: { value: d(0) },
        },
        tiles: {
          sold: money(1000, 800),
          soldCount: { certificates: 3, abonements: 2 },
          refunded: '0.00',
          redeemed: money(600, null),
          redeemedCounts: { payments: 4, visits: 6 },
          expired: money(50, null),
          closing: money(2000, null),
        },
        weekly: [],
        certificates: {},
        abonements: { visitsLeft: 12, clientsWithVisitsLeft: 5 },
      })),
    };
    const audience = {
      audience: vi.fn(async () => [{ clientId: 'c1', locationId: LOC_1 }]),
    };
    const clients = {
      contactsInBrand: vi.fn(
        async () =>
          new Map([
            [
              'c1',
              {
                id: 'c1',
                firstName: 'Анна',
                lastName: 'Ковалёва',
                phone: '+375291112233',
              },
            ],
          ]),
      ),
    };
    const section = new LoyaltyReportSection(
      analytics as never,
      audience as never,
      clients as never,
      testLinks(),
    );
    const lines = await text(section);
    expect(lines).toContain(
      'Продано: 1 000,00 BYN, было 800,00 BYN, на 25% больше. Сертификатов 3, абонементов 2. Сертификаты и абонементы, проданные в этом филиале.',
    );
    expect(lines).toContain(
      'Скоро закончится абонемент у 1 клиента: остался 1 визит или срок кончается в ближайшие 14 дней. Последний визит был в этом филиале.',
    );
    expect(lines).toContain('Анна Ковалёва, +375291112233 [client_id=c1]');
    expect(audience.audience).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: BRAND,
        locations: [expect.objectContaining({ id: LOC_1 })],
      }),
      expect.objectContaining({ abonementEnding: true }),
      expect.any(Date),
    );

    // Without access to clients only the count.
    const noClients = withoutClientRead(
      insightsContext({ [LOC_1]: BusinessRole.MANAGER }),
    );
    const counted = await section.read(novemberRequest(noClients));
    expect(counted.join('\n')).toContain(
      'Скоро закончится абонемент у 1 клиента',
    );
    expect(counted.join('\n')).not.toMatch(/Ковалёва/);
  });
});
