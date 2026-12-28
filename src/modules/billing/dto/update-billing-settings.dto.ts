import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class UpdateBillingSettingsDto {
  @ApiProperty({
    example: 'BY',
    description: 'Prices of this country apply to countries without their own',
  })
  @TrimString()
  @Matches(regularExpressions.countryCode)
  defaultCountryCode: string;

  @ApiProperty({ minimum: 1, maximum: 365, example: 30 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  trialDays: number;

  @ApiProperty({ minimum: 0, maximum: 30, example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  graceDays: number;

  @ApiProperty({
    type: [Number],
    example: [7, 3, 1],
    description: 'Days before access ends when reminders go out',
  })
  @IsArray()
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(60, { each: true })
  reminderDaysBefore: number[];

  @ApiProperty({ minimum: 1, maximum: 90, example: 14 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  paymentRequestTtlDays: number;

  @ApiProperty({
    minimum: 0,
    maximum: 30,
    example: 3,
    description: 'Extra grace days an open request grants once per cycle',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  pendingRequestGraceDays: number;

  @ApiProperty({
    description: 'Turns on limits and the block after grace days',
  })
  @IsBoolean()
  enforcementEnabled: boolean;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 1000,
    example: 10,
    description:
      'US dollars a day the model may cost in the AI of the team; over it the AI pauses until midnight, 0 pauses it now. Left out: stays',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  aiDailySpendingLimit?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 1000,
    example: 20,
    description:
      'US dollars a day the model may cost in the AI for clients: trials pause at a half, paid brands at the double, 0 pauses everybody now. Left out: stays',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  aiClientDailySpendingLimit?: number;
}
