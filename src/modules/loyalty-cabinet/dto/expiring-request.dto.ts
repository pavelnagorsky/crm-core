import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  LOYALTY_EXPIRING_DEFAULT_DAYS,
  LOYALTY_EXPIRING_MAX_DAYS,
} from '../constants/loyalty-cabinet.constants.js';

export class ExpiringRequestDto {
  @ApiProperty({
    type: Number,
    required: false,
    default: LOYALTY_EXPIRING_DEFAULT_DAYS,
    description: 'The last valid day is at most this many days from today in the zone of the location.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LOYALTY_EXPIRING_MAX_DAYS)
  days: number = LOYALTY_EXPIRING_DEFAULT_DAYS;

  @ApiProperty({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiProperty({ type: Number, default: 10 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 10;
}
