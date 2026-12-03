import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';

/** A gift certificate part of a payment. */
export class PaymentCertificateDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    description: 'LoyaltyAccount id of the certificate (from certificates/lookup).',
  })
  @IsUUID()
  accountId: string;

  @IsPositivePrice(
    'Paid from this certificate, > 0. Not above its balance (409 CERTIFICATE_BALANCE_EXCEEDED) nor what it may pay in the order (409 CERTIFICATE_SCOPE_EXCEEDED).',
  )
  amount: string;
}
