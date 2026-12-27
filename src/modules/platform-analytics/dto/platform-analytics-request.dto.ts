import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';

export class PlatformAnalyticsRequestDto {
  @ApiProperty({
    enum: AnalyticsPeriod,
    enumName: 'AnalyticsPeriod',
    default: AnalyticsPeriod.DAYS_30,
    required: false,
    description:
      'Whole days in Minsk, today included. 12m: this month and the 11 before it',
  })
  @IsOptional()
  @IsEnum(AnalyticsPeriod)
  period: AnalyticsPeriod = AnalyticsPeriod.DAYS_30;
}
