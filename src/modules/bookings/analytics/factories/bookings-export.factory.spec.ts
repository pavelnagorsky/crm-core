import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../../shared/export/testing/read-export-table.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../../../dashboard/testing/analytics-export.fixtures.js';
import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';
import { LeadTimeBucket } from '../../enums/lead-time-bucket.enum.js';
import { AnalyticsBookingsDto } from '../dto/analytics-bookings.dto.js';
import { BookingsExportFactory } from './bookings-export.factory.js';

function report(): AnalyticsBookingsDto {
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    granularity: SeriesGranularity.WEEK,
    tiles: {
      total: exportKpi(50, MetricUnit.COUNT, 40, 25),
      completed: {
        kpi: exportKpi(40, MetricUnit.COUNT, 30, 33.3),
        sharePct: 80,
      },
      cancelled: { kpi: exportKpi(6, MetricUnit.COUNT, 5, 20), sharePct: 12 },
      noShow: { kpi: exportKpi(4, MetricUnit.COUNT, 5, -20), sharePct: 8 },
      lostRevenue: exportKpi(240, MetricUnit.CURRENCY, 300, -20),
    },
    daily: [
      {
        from: '2026-11-01T21:00:00.000Z',
        to: '2026-11-08T21:00:00.000Z',
        completed: 10,
        upcoming: 0,
        cancelled: 2,
        noShow: 1,
        previousTotal: 9,
      },
    ],
    channels: {
      rows: [
        {
          channel: BookingReportChannel.PUBLIC_PAGE,
          count: 30,
          sharePct: 60,
          cancelPct: 10,
        },
      ],
      selfBookedPct: 70,
      onlineOffHoursPct: 35,
    },
    leadTime: {
      avgDays: 3.5,
      buckets: [
        { bucket: LeadTimeBucket.D1_2, count: 20, sharePct: 40, cancelPct: 5 },
      ],
    },
    cancellations: { byClient: 4, bySalon: 2, lateCount: 3, noShow: 4 },
    noShowClients: [
      {
        clientId: 'c1',
        name: '',
        noShows: 2,
        cancellations: 1,
        bookings: 5,
        lastVisitAt: '2026-11-20T08:00:00.000Z',
      },
      {
        clientId: 'c2',
        name: 'Анна',
        noShows: 1,
        cancellations: 0,
        bookings: 1,
        lastVisitAt: null,
      },
    ],
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('BookingsExportFactory', () => {
  const factory = new BookingsExportFactory();

  it('writes the blocks of the bookings tab', async () => {
    const file = factory.build(report(), exportRange());
    expect(file.filename).toBe('analitika-zapisi-2026-11-01-2026-11-30.xlsx');
    const text = lines(await readExportTable(file));
    expect(text).toContain('Потери, BYN|240|300|-20');
    expect(text).toContain(
      'Период|Завершены|Впереди|Отмены|Неявки|Всего в прошлом периоде',
    );
    expect(text).toContain('2026-11-02 - 2026-11-08|10|0|2|1|9');
    expect(text).toContain('Страница записи|30|60|10');
    expect(text).toContain('Записались сами, %|70');
    expect(text).toContain('За 1-2 дня|20|40|5');
    expect(text).toContain('В среднем, дн.|3.5');
    expect(text).toContain('Отменили меньше чем за сутки|3');
    expect(text).toContain('Без имени|2|1|5|2026-11-20');
    expect(text).toContain('Анна|1|0|1|Не был');
  });

  it('drops the previous totals when the comparison is off', async () => {
    const text = lines(
      await readExportTable(factory.build(report(), exportRange(false))),
    );
    expect(text).toContain('Период|Завершены|Впереди|Отмены|Неявки');
    expect(text).toContain('2026-11-02 - 2026-11-08|10|0|2|1');
  });
});
