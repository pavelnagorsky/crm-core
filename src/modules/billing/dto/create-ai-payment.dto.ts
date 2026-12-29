import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsOptional, ValidateNested } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { PaymentWay } from '../enums/payment-way.enum.js';
import { RenewalAgreementDto } from './renewal-agreement.dto.js';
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

  @ApiPropertyOptional({
    type: () => RenewalAgreementDto,
    description:
      '«Оплатить с автопродлением», only with way ONLINE and when the quote has renewal',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RenewalAgreementDto)
  renewal?: RenewalAgreementDto;
}
