import { BookingStatus, Prisma } from '@prisma/client';
import { MetricUnit } from '../../../../dashboard/enums/metric-unit.enum.js';
import { ResolvedRange } from '../../../../dashboard/interfaces/resolved-range.interface.js';
import {
  LOC_1,
  kpi,
  novemberRange,
  novemberRequest,
  plain,
  testLinks,
} from '../testing/insights-context.js';
import { OverviewReportSection } from './overview-report.section.js';

const d = (value: number) => new Prisma.Decimal(value);

function setup(range: ResolvedRange = novemberRange()) {
  const compared = range.compareWithPrevious;
  const overview = {
    read: vi.fn(async () => ({
      range,
      previous: compared
        ? {
            revenue: {
              bookingSnapshot: {
                byStatus: new Map([
                  [BookingStatus.CANCELLED, { count: 25 }],
                  [BookingStatus.NO_SHOW, { count: 8 }],
                ]),
              },
            },
          }
        : undefined,
    })),
  };
  const was = (value: number) => (compared ? value : null);
  const factory = {
    build: vi.fn(() => ({
      currency: 'BYN',
      kpis: {
        revenue: kpi(18420, was(20240), MetricUnit.CURRENCY),
        visits: kpi(312, was(325)),
        avgCheck: kpi(59.04, was(62.28), MetricUnit.CURRENCY),
        occupancyPct: kpi(63, was(71), MetricUnit.PERCENT),
        repeatVisitsPct: kpi(40, was(38), MetricUnit.PERCENT),
      },
      bookings: { cancelled: 30, noShow: 11, upcoming: 0, lostRevenue: 2310 },
    })),
  };
  const staffReport = {
    read: vi.fn(async () => ({
      names: new Map([
        ['s1', 'Мария'],
        ['s2', 'Ольга'],
      ]),
      performance: {
        rows: [
          {
            staffId: 's1',
            current: { revenue: d(4100) },
            previous: { revenue: d(5000) },
          },
          {
            staffId: 's2',
            current: { revenue: d(3300) },
            previous: { revenue: d(3000) },
          },
        ],
      },
    })),
  };
  const servicesReport = {
    read: vi.fn(async () => ({
      current: {
        services: [{ serviceId: 'a', title: 'Стрижка', revenue: d(7000) }],
      },
      previous: {
        services: [
          { serviceId: 'a', title: 'Стрижка', revenue: d(7500) },
          { serviceId: 'b', title: 'Укладка', revenue: d(200) },
        ],
      },
    })),
  };
  const section = new OverviewReportSection(
    overview as never,
    factory as never,
    staffReport as never,
    servicesReport as never,
    testLinks(),
  );
  return { section, staffReport };
}

describe('OverviewReportSection', () => {
  it('answers in the words of the product plan sample', async () => {
    const { section } = setup();
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines).toEqual([
      'Локон, 1-30 ноября.',
      'Сравниваем с предыдущими 30 днями: 2-31 октября.',
      'Выручка: 18 420,00 BYN, было 20 240,00 BYN, на 9% меньше. Услуги, товары, сертификаты и абонементы.',
      'Что повлияло: визитов меньше - минус 809,64 BYN, средний чек ниже - минус 1 010,36 BYN.',
      'Больше всего изменилась выручка сотрудников: Мария - минус 900,00 BYN, Ольга - плюс 300,00 BYN.',
      'Больше всего изменилась выручка услуг: Стрижка - минус 500,00 BYN, Укладка - минус 200,00 BYN.',
      'Визиты: 312, было 325. Завершённые записи.',
      'Средний чек: 59,04 BYN, было 62,28 BYN, на 5% меньше. Выручка на один визит.',
      'Загрузка: 63%, было 71%. Какую часть рабочего времени заняли записи.',
      'Повторные визиты: 40%, было 38%. Доля визитов тех, кто уже приходил.',
      'Отмены и неявки: 41, было 33. Стоимость этих записей - 2 310,00 BYN.',
      `Проверить: https://klendo.by/app/locations/${LOC_1}/analytics`,
    ]);
  });

  it('says why there is no comparison and reads no movers', async () => {
    const { section, staffReport } = setup(
      novemberRange({
        compareWithPrevious: false,
        previousHasData: false,
        dataSince: new Date('2026-11-02T21:00:00Z'),
        from: new Date('2026-11-02T21:00:00Z'),
      }),
    );
    const lines = (await section.read(novemberRequest())).map(plain);
    expect(lines.slice(0, 4)).toEqual([
      'Локон, 3-30 ноября.',
      'Данные в Klendo с 3 ноября: считаем с этого дня.',
      'Сравнить не с чем: данные в Klendo с 3 ноября.',
      'Выручка: 18 420,00 BYN. Услуги, товары, сертификаты и абонементы.',
    ]);
    expect(lines.join('\n')).not.toMatch(/Что повлияло|NaN|undefined|null/);
    expect(staffReport.read).not.toHaveBeenCalled();
  });

  it('gives one line per location for a comparison of locations', async () => {
    const { section } = setup();
    expect(plain(await section.line(novemberRequest()))).toBe(
      `Локон: выручка 18 420,00 BYN (было 20 240,00 BYN, на 9% меньше), визитов 312, средний чек 59,04 BYN, загрузка 63%. Проверить: https://klendo.by/app/locations/${LOC_1}/analytics`,
    );
  });
});
