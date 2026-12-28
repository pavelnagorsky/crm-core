import { ApiProperty } from '@nestjs/swagger';
import { AiAddonPaymentKind } from '@prisma/client';
import { IsEnum, IsInt, Max, Min } from 'class-validator';
import { RecordedPaymentDto } from './recorded-payment.dto.js';

/** «Записать оплату» for the AI for clients: any pack, any amount. */
export class RecordAiPaymentDto extends RecordedPaymentDto {
  @ApiProperty({
    enum: AiAddonPaymentKind,
    enumName: 'AiAddonPaymentKind',
    description:
      'PERIOD: new months. UPGRADE: the pack for the paid months with fewer dialogues, billingPeriod is not used',
  })
  @IsEnum(AiAddonPaymentKind)
  kind: AiAddonPaymentKind;

  @ApiProperty({ example: 150, description: 'Dialogues a month' })
  @IsInt()
  @Min(1)
  @Max(100_000)
  dialogs: number;
}
