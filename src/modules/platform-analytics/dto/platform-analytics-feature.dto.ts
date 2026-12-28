import { ApiProperty } from '@nestjs/swagger';
import { PlatformFeature } from '@prisma/client';
import { PlatformAnalyticsChangeDto } from './platform-analytics-change.dto.js';

/** How many working businesses used it in the period. */
export class PlatformAnalyticsFeatureDto extends PlatformAnalyticsChangeDto {
  @ApiProperty({ enum: PlatformFeature, enumName: 'PlatformFeature' })
  feature: PlatformFeature;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Whole percent of the working businesses; null: fewer than 20 work',
  })
  share: number | null;
}
