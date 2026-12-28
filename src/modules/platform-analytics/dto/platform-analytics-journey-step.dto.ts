import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsJourneyStep } from '../enums/analytics-journey-step.enum.js';

export class PlatformAnalyticsJourneyStepDto {
  @ApiProperty({
    enum: AnalyticsJourneyStep,
    enumName: 'AnalyticsJourneyStep',
  })
  step: AnalyticsJourneyStep;

  @ApiProperty({ description: 'People who have ever got to the step' })
  count: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Whole percent of the registered; for PAID, of those who are not on the way any more. Null: fewer than 20 in the base',
  })
  share: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Got here and not to the next step: the length of JOURNEY_NO_BUSINESS, JOURNEY_NOT_SET_UP, JOURNEY_NOT_WORKING and JOURNEY_NOT_PAID; null for PAID',
  })
  stuck: number | null;
}
