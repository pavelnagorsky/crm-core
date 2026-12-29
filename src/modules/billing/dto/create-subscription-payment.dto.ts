import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { PaymentWay } from '../enums/payment-way.enum.js';
import { PaymentQuoteRequestDto } from './payment-quote-request.dto.js';

/** The owner pays for the plan. */
export class CreateSubscriptionPaymentDto extends PaymentQuoteRequestDto {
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
    maxLength: 1000,
    description:
      'Owner comment for the platform, e.g. preferred payment method',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
