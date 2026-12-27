import { ApiProperty, IntersectionType, PickType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { AnalyticsMetric } from '../enums/analytics-metric.enum.js';
import { PlatformAnalyticsRequestDto } from './platform-analytics-request.dto.js';

export class PlatformAnalyticsDrillRequestDto extends IntersectionType(
  PlatformAnalyticsRequestDto,
  PickType(PaginationRequestDto, ['page', 'pageSize']),
) {
  @ApiProperty({
    enum: AnalyticsMetric,
    enumName: 'AnalyticsMetric',
    description: 'The number whose list to open',
  })
  @IsEnum(AnalyticsMetric)
  metric: AnalyticsMetric;

  @ApiProperty({
    required: false,
    description:
      'Which one of a row of numbers: the key of a breakdown, `weekStart` of a week, `yyyy-MM` of a month, the key of a plan, the kind of business (`NO_DATA`: not named), the feature. RECEIVED without it: the whole period',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  bucket?: string;
}
