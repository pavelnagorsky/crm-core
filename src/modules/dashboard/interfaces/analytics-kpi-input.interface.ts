import { MetricUnit } from '../enums/metric-unit.enum.js';
import { AnalyticsSeriesPoint } from './analytics-series-point.interface.js';

export interface AnalyticsKpiInput {
  unit: MetricUnit;
  value: number;
  /** Undefined when the comparison is off. */
  previous?: number;
  /** False for a number the salon wants lower: cancellations, no-shows. */
  higherIsBetter: boolean;
  points: AnalyticsSeriesPoint[];
  previousPoints: AnalyticsSeriesPoint[];
}
