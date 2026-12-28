import { ApiProperty } from '@nestjs/swagger';
import { BillingPeriod } from '@prisma/client';
import { IsEnum, IsInt, Min } from 'class-validator';

export class AiPackChoiceDto {
  @ApiProperty({ example: 150, description: 'Dialogues a month' })
  @IsInt()
  @Min(1)
  dialogs: number;

  @ApiProperty({
    enum: BillingPeriod,
    enumName: 'BillingPeriod',
    description: 'Not used for a bigger pack: paid months keep their dates',
  })
  @IsEnum(BillingPeriod)
  billingPeriod: BillingPeriod;
}
