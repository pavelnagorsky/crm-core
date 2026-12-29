import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, MaxLength } from 'class-validator';
import { TrimString } from '../../../../shared/transforms/trim-string.transform.js';
import { PaymentLinkTokenDto } from './payment-link-token.dto.js';

export class PayByLinkDto extends PaymentLinkTokenDto {
  @ApiPropertyOptional({
    maxLength: 255,
    description: 'Where the payment company sends its receipt',
  })
  @TrimString()
  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;
}
