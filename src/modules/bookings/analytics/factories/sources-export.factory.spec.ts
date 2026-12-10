import { describe, expect, it } from 'vitest';
import { readExportTable } from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import {
  EXPORT_PERIOD,
  EXPORT_PREVIOUS_PERIOD,
  exportKpi,
  exportRange,
} from '../../../dashboard/testing/analytics-export.fixtures.js';
import { SourcesFunnelStep } from '../enums/sources-funnel-step.enum.js';
import { AnalyticsSourcesDto } from '../dto/analytics-sources.dto.js';
import { SourcesExportFactory } from './sources-export.factory.js';

const tile = (value: number) => ({ kpi: exportKpi(value), pct: null });

function report(): AnalyticsSourcesDto {
  const row = {
    views: 100,
    bookings: 10,
    conversionPct: 10,
    came: 8,
    revenue: 320.5,
    newClients: 3,
  };
  return {
    period: EXPORT_PERIOD,
    previousPeriod: EXPORT_PREVIOUS_PERIOD,
    currency: 'BYN',
    tiles: {
      views: exportKpi(100, MetricUnit.COUNT, 80, 25),
      onlineBookings: tile(10),
      came: tile(8),
      newClients: tile(3),
      onlineRevenue: tile(320.5),
    },
    funnel: [
      {
        step: SourcesFunnelStep.PAGE_VIEW,
        count: 100,
        pctOfFirst: 100,
        previous: 80,
      },
      {
        step: SourcesFunnelStep.SERVICE_SELECT,
        count: null,
        pctOfFirst: null,
        previous: null,
      },
    ],
    funnelStepsSince: null,
    sources: [
      { ...row, source: TrafficSource.INSTAGRAM },
      { ...row, source: null, views: null, conversionPct: null },
    ],
    totals: { ...row, source: null },
    untaggedBookings: 4,
  };
}

const lines = (rows: string[][]) =>
  rows.map((row) => row.join('|').replace(/\|+$/, ''));

describe('SourcesExportFactory', () => {
  const locale = new LocaleService();
  locale.onModuleInit();
  const factory = new SourcesExportFactory(locale);

  it('writes the funnel and the sources with their names', async () => {
    const file = factory.build(report(), exportRange());
    expect(file.filename).toBe(
      'analitika-istochniki-2026-11-01-2026-11-30.xlsx',
    );
    const text = lines(await readExportTable(file));
    expect(text).toContain('Просмотры|100|80|25');
    expect(text).toContain('Открыли страницу записи|100|100|80');
    expect(text).toContain('Выбрали услугу');
    expect(text).toContain('Instagram|100|10|10|8|3|320.5');
    expect(text).toContain('Не указан||10||8|3|320.5');
    expect(text).toContain('Итого|100|10|10|8|3|320.5');
    expect(text).toContain('Записей без метки|4');
  });
});
