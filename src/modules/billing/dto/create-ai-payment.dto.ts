import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { PaymentWay } from '../enums/payment-way.enum.js';
import { AiPackChoiceDto } from './ai-pack-choice.dto.js';

export class CreateAiPaymentDto extends AiPackChoiceDto {
  @IsPositivePrice('The amount of the quote the owner has seen')
  expectedAmount: string;

  @ApiProperty({
    enum: PaymentWay,
    enumName: 'PaymentWay',
    description: 'ONLINE only where canPayOnline of the quote is true',
  })
  @IsEnum(PaymentWay)
  way: PaymentWay;
}
