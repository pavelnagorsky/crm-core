import { AnalyticsKpiDto } from '../dto/analytics-kpi.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';

/** November 2026 in Minsk, compared with October. */
export function exportRange(compareWithPrevious = true): ResolvedRange {
  return {
    from: new Date('2026-10-31T21:00:00Z'),
    to: new Date('2026-11-30T21:00:00Z'),
    previousFrom: new Date('2026-09-30T21:00:00Z'),
    previousTo: new Date('2026-10-31T21:00:00Z'),
    granularity: SeriesGranularity.WEEK,
    timezone: 'Europe/Minsk',
    currency: 'BYN',
    compareWithPrevious,
    dataSince: new Date('2020-01-01T00:00:00.000Z'),
    previousHasData: true,
  };
}

/** The period of `exportRange` as the report DTOs carry it. */
export const EXPORT_PERIOD = {
  from: '2026-10-31T21:00:00.000Z',
  to: '2026-11-30T21:00:00.000Z',
};

export const EXPORT_PREVIOUS_PERIOD = {
  from: '2026-09-30T21:00:00.000Z',
  to: '2026-10-31T21:00:00.000Z',
};

/** A headline number without its chart series. */
export function exportKpi(
  value: number,
  unit = MetricUnit.COUNT,
  previous: number | null = null,
  deltaPct: number | null = null,
): AnalyticsKpiDto {
  return {
    unit,
    value,
    previous,
    deltaPct,
    higherIsBetter: true,
    points: [],
    previousPoints: [],
  };
}
