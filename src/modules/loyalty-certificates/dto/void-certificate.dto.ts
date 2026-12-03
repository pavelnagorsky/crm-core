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
      'Optional refund of money, recorded as a REFUND of the sale order at the sale location in the same transaction, with the void reason. Not allowed (409 PAYMENT_TRACKING_DISABLED) when the sale location does not track payments; the void without a refund works.',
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
