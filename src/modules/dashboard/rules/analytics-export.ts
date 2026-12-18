import {
  ReportBlock,
  ReportCell,
} from '../../../shared/export/interfaces/report-block.interface.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AnalyticsKpiDto } from '../dto/analytics-kpi.dto.js';
import { WidgetPeriodDto } from '../dto/widget-period.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';

/** A client without a name in the lists of the reports. */
export const NAMELESS_CLIENT = 'Без имени';

/** The sheet of every analytics tab export. */
export const ANALYTICS_EXPORT_SHEET = 'Отчёт';

const UNIT_SUFFIX: Record<Exclude<MetricUnit, MetricUnit.CURRENCY>, string> = {
  [MetricUnit.COUNT]: '',
  [MetricUnit.PERCENT]: ', %',
  [MetricUnit.MINUTES]: ', мин',
  [MetricUnit.HOURS]: ', ч',
  [MetricUnit.DAYS]: ', дн.',
};

/** A label with its unit: «Выручка, BYN», «Загрузка, %». */
export function unitLabel(
  label: string,
  unit: MetricUnit,
  currency: string,
): string {
  return unit === MetricUnit.CURRENCY
    ? `${label}, ${currency}`
    : `${label}${UNIT_SUFFIX[unit]}`;
}

/** First day of a period in the location zone, YYYY-MM-DD. */
export function firstDay(period: { from: string }, timezone: string): string {
  return TimeUtils.zonedDateStr(new Date(period.from), timezone);
}

/** Last day of a period whose `to` is exclusive, YYYY-MM-DD. */
export function lastDay(period: { to: string }, timezone: string): string {
  return TimeUtils.zonedDateStr(new Date(Date.parse(period.to) - 1), timezone);
}

/** «2026-11-07 - 2026-12-06», or one day when the period is a day. */
export function periodLabel(
  period: { from: string; to: string },
  timezone: string,
): string {
  const from = firstDay(period, timezone);
  const to = lastDay(period, timezone);
  return from === to ? from : `${from} - ${to}`;
}

/** `<basename>-<first day>-<last day>.xlsx`. */
export function analyticsExportFilename(
  basename: string,
  period: WidgetPeriodDto,
  timezone: string,
): string {
  return `${basename}-${firstDay(period, timezone)}-${lastDay(period, timezone)}.xlsx`;
}

/** The period of the report and the one it is compared with. */
export function periodBlock(
  period: WidgetPeriodDto,
  previousPeriod: WidgetPeriodDto | null,
  range: Pick<ResolvedRange, 'timezone' | 'compareWithPrevious'>,
): ReportBlock {
  const rows: ReportCell[][] = [
    ['Период', periodLabel(period, range.timezone)],
  ];
  if (range.compareWithPrevious && previousPeriod)
    rows.push(['Сравнение с', periodLabel(previousPeriod, range.timezone)]);
  return { title: 'Отчёт за период', header: [], rows };
}

/** Whether the report shows the previous period: the columns of comparison follow it. */
export function compareColumns(range: ResolvedRange): readonly string[] {
  return range.compareWithPrevious ? ['Прошлый период', 'Изменение, %'] : [];
}

/** Headline numbers: value, and with the comparison the previous value and the change. */
export function kpiBlock(
  title: string,
  kpis: readonly (readonly [string, AnalyticsKpiDto])[],
  range: ResolvedRange,
): ReportBlock {
  return {
    title,
    header: ['Показатель', 'Значение', ...compareColumns(range)],
    rows: kpis.map(([label, kpi]) => [
      unitLabel(label, kpi.unit, range.currency),
      kpi.value,
      ...(range.compareWithPrevious ? [kpi.previous, kpi.deltaPct] : []),
    ]),
  };
}

/** A day of an instant in the location zone, YYYY-MM-DD; a missing one is `none`. */
export function dayOf(
  value: string | null,
  timezone: string,
  none = '',
): string {
  return value ? TimeUtils.zonedDateStr(new Date(value), timezone) : none;
}
