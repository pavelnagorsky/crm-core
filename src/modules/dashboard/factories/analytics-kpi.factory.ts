import { Injectable } from '@nestjs/common';
import { AnalyticsKpiPointDto } from '../dto/analytics-kpi-point.dto.js';
import { AnalyticsKpiDto } from '../dto/analytics-kpi.dto.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { AnalyticsKpiInput } from '../interfaces/analytics-kpi-input.interface.js';
import { AnalyticsSeriesPoint } from '../interfaces/analytics-series-point.interface.js';
import { AnalyticsTimeline } from '../interfaces/analytics-timeline.interface.js';
import { ResolvedRange } from '../interfaces/resolved-range.interface.js';
import { deltaPct, seriesPoints } from '../rules/analytics-kpi.js';
import { DashboardBucketFactory } from './dashboard-bucket.factory.js';

const DIGITS: Record<MetricUnit, number> = {
  [MetricUnit.CURRENCY]: 2,
  [MetricUnit.PERCENT]: 1,
  [MetricUnit.COUNT]: 0,
  [MetricUnit.MINUTES]: 0,
  [MetricUnit.HOURS]: 1,
  [MetricUnit.DAYS]: 1,
};

/** Builds the `AnalyticsKpiDto` every analytics tab shares, and the timeline its series run on. */
@Injectable()
export class AnalyticsKpiFactory {
  constructor(private readonly buckets: DashboardBucketFactory) {}

  timeline(range: ResolvedRange): AnalyticsTimeline {
    return {
      starts: this.buckets.bucketStarts(range),
      end: range.to,
      previousStarts: this.buckets.bucketStartsForBounds(
        range.previousFrom,
        range.previousTo,
        range.granularity,
        range.timezone,
      ),
      previousEnd: range.previousTo,
    };
  }

  /**
   * One number with its series. `values` run on the timeline's buckets; `previousValues` on the previous
   * period's, and are left out when the comparison is off.
   */
  build(
    timeline: AnalyticsTimeline,
    input: Omit<AnalyticsKpiInput, 'points' | 'previousPoints'> & {
      values: readonly number[];
      previousValues?: readonly number[];
    },
  ): AnalyticsKpiDto {
    return this.fromPoints({
      ...input,
      points: seriesPoints(timeline.starts, timeline.end, input.values),
      previousPoints: input.previousValues
        ? seriesPoints(
            timeline.previousStarts,
            timeline.previousEnd,
            input.previousValues,
          )
        : [],
    });
  }

  fromPoints(input: AnalyticsKpiInput): AnalyticsKpiDto {
    const round = (value: number) => +value.toFixed(DIGITS[input.unit]);
    const toDtos = (points: AnalyticsSeriesPoint[]) =>
      points.map((point) =>
        AnalyticsKpiPointDto.fromPoint({ ...point, value: round(point.value) }),
      );
    const compared = input.previous !== undefined;
    return {
      unit: input.unit,
      value: round(input.value),
      previous: compared ? round(input.previous!) : null,
      deltaPct: compared ? deltaPct(input.value, input.previous!) : null,
      higherIsBetter: input.higherIsBetter,
      points: toDtos(input.points),
      previousPoints: toDtos(input.previousPoints),
    };
  }
}
