import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsJourneyStep as Step } from '../enums/analytics-journey-step.enum.js';
import { AnalyticsMetric as Metric } from '../enums/analytics-metric.enum.js';
import { GrowthSnapshot } from '../interfaces/growth-snapshot.interface.js';
import { listKey } from '../rules/business-lists.js';
import { shareOf } from '../rules/slices.js';
import { PlatformAnalyticsJourneyStepDto } from './platform-analytics-journey-step.dto.js';

export class PlatformAnalyticsJourneyDto {
  @ApiProperty({
    type: () => PlatformAnalyticsJourneyStepDto,
    isArray: true,
    description:
      'Of the people who registered in the period without an invitation',
  })
  steps: PlatformAnalyticsJourneyStepDto[];

  @ApiProperty({
    description:
      '«Ещё в пути»: registered less than 45 days ago and did not pay',
  })
  onTheWay: number;

  @ApiProperty({
    description: 'How many of the stuck at WORKED are on the trial',
  })
  notPaidOnTrial: number;

  static fromSnapshot({
    journey,
    lists,
  }: GrowthSnapshot): PlatformAnalyticsJourneyDto {
    const { reached, onTheWay, withoutBusiness, notPaidOnTrial } = journey;
    const registered = reached[Step.REGISTERED];
    const stuck: Record<Step, number | null> = {
      [Step.REGISTERED]: withoutBusiness,
      [Step.CREATED_BUSINESS]: lists[listKey(Metric.JOURNEY_NOT_SET_UP)].length,
      [Step.SET_UP]: lists[listKey(Metric.JOURNEY_NOT_WORKING)].length,
      [Step.WORKED]: lists[listKey(Metric.JOURNEY_NOT_PAID)].length,
      [Step.PAID]: null,
    };
    return Object.assign(new PlatformAnalyticsJourneyDto(), {
      steps: Object.values(Step).map((step) => ({
        step,
        count: reached[step],
        share: shareOf(
          reached[step],
          step === Step.PAID ? registered - onTheWay : registered,
        ),
        stuck: stuck[step],
      })),
      onTheWay,
      notPaidOnTrial,
    });
  }
}
