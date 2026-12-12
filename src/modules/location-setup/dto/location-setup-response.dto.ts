import { ApiProperty } from '@nestjs/swagger';
import { LaunchStepsDto } from './launch-steps.dto.js';
import { PageReadinessItemDto } from './page-readiness-item.dto.js';
import { SetupBookingPageDto } from './setup-booking-page.dto.js';
import { SetupRecommendationItemDto } from './setup-recommendation-item.dto.js';

export class LocationSetupResponseDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'When the three launch steps were first done; set once and kept',
  })
  launchedAt: string | null;

  @ApiProperty({ type: () => LaunchStepsDto })
  steps: LaunchStepsDto;

  @ApiProperty({ type: () => SetupBookingPageDto, nullable: true })
  bookingPage: SetupBookingPageDto | null;

  @ApiProperty({ type: () => PageReadinessItemDto, isArray: true })
  readiness: PageReadinessItemDto[];

  @ApiProperty({
    type: () => SetupRecommendationItemDto,
    isArray: true,
    description: 'SMS_REMINDERS only for readers who manage location settings',
  })
  recommendations: SetupRecommendationItemDto[];
}
