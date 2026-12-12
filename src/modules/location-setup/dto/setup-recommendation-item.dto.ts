import { ApiProperty } from '@nestjs/swagger';
import { SetupRecommendationLevel } from '../enums/setup-recommendation-level.enum.js';
import { SetupRecommendationStatus } from '../enums/setup-recommendation-status.enum.js';
import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';

export class SetupRecommendationItemDto {
  @ApiProperty({ enum: SetupRecommendation, enumName: 'SetupRecommendation' })
  key: SetupRecommendation;

  @ApiProperty({
    enum: SetupRecommendationLevel,
    enumName: 'SetupRecommendationLevel',
  })
  level: SetupRecommendationLevel;

  @ApiProperty({
    enum: SetupRecommendationStatus,
    enumName: 'SetupRecommendationStatus',
  })
  status: SetupRecommendationStatus;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'CLIENT_IMPORT: clients imported; null for the others',
  })
  count: number | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'CLIENT_IMPORT: the last import; null for the others',
  })
  lastAt: string | null;
}
