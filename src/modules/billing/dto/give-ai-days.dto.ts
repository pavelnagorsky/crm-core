import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { BillingReasonDto } from './billing-reason.dto.js';

/** «Подарить дни» of the AI for clients. */
export class GiveAiDaysDto extends BillingReasonDto {
  @ApiProperty({ minimum: 1, maximum: 365, example: 7 })
  @IsInt()
  @Min(1)
  @Max(365)
  days: number;
}
