import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { BillingReasonDto } from './billing-reason.dto.js';

export class SetAiLimitDto extends BillingReasonDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 100000,
    description:
      'Requests a month for this brand, a trial one too; null: as in the plan, 0: the AI is off',
  })
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(0)
  @Max(100000)
  monthlyLimit: number | null;
}
