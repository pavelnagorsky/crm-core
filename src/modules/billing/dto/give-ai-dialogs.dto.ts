import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { BillingReasonDto } from './billing-reason.dto.js';

/** «Вернуть диалоги» of the AI for clients. */
export class GiveAiDialogsDto extends BillingReasonDto {
  @ApiProperty({
    minimum: 1,
    maximum: 100_000,
    example: 20,
    description: 'For this month only, the next one is as it was',
  })
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs: number;
}
