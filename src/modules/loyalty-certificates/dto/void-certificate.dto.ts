import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsClientPaymentKey } from '../../payments/decorators/is-client-payment-key.decorator.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { CERTIFICATE_REASON_MAX_LENGTH } from '../constants/loyalty-certificates.constants.js';
import { VoidCertificateRefundDto } from './void-certificate-refund.dto.js';

export class VoidCertificateDto {
  @ApiProperty({ type: String, minLength: 1, maxLength: CERTIFICATE_REASON_MAX_LENGTH })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(CERTIFICATE_REASON_MAX_LENGTH)
  reason: string;

  @ApiProperty({
    type: () => VoidCertificateRefundDto,
    required: false,
    nullable: true,
    description:
      'Optional refund of money, with payment tracking on or off. The amount is written on the VOID line (refundAmount) and counts in revenue by its date. Where the sale location tracks payments, a REFUND of the sale order is also recorded at the sale location in the same transaction, with the void reason and the same date; its method is derived from how the sale was paid. Where it does not, the payment journal is not touched.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => VoidCertificateRefundDto)
  refund?: VoidCertificateRefundDto | null;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description:
      'Like the key of a payment: a retry returns the first result. A different request with the key: 409 PAYMENT_IDEMPOTENCY_CONFLICT.',
  })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsClientPaymentKey()
  idempotencyKey: string;
}
