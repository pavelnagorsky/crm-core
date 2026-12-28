import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { BillingReasonDto } from './billing-reason.dto.js';

/** «Продлить доступ»: exactly one of days and until. */
export class ProlongSubscriptionDto extends BillingReasonDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 3660, example: 14 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3660)
  days?: number;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2027-02-01',
    description:
      'New access end (YYYY-MM-DD, exclusive) in the timezone of the business',
  })
  @IsOptional()
  @IsCalendarDate()
  until?: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'The end of access the days are added to; another one now answers SUBSCRIPTION_CHANGED',
  })
  @IsDateString()
  knownAccessEndsAt: string;

  @ApiPropertyOptional({
    description: 'true: nothing is written, the answer has the new end',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
