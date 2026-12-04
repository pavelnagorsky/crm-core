import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';

/** Money given back to the buyer when a certificate is voided. */
export class VoidCertificateRefundDto {
  @IsPositivePrice(
    'Greater than 0 and at most the balance (409 CERTIFICATE_REFUND_EXCEEDS_BALANCE). Where the sale location tracks payments, also at most what this method brought the sale order (409 PAYMENT_REFUND_EXCEEDS_PAID). Written on the VOID line as refundAmount in both cases.',
  )
  amount: string;

  @ApiProperty({
    enum: CertificateRefundMethod,
    enumName: 'CertificateRefundMethod',
    required: false,
    nullable: true,
    description:
      'A payment mark for the cash register check. Required where the sale location tracks payments, absent where it does not (400 VALIDATION_ERROR { field: refund.method }).',
  })
  @IsOptional()
  @IsEnum(CertificateRefundMethod)
  method?: CertificateRefundMethod | null;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    example: '2026-11-20T10:00:00',
    description:
      'Local datetime of the sale location without offset; omitted: now. Same limits as a payment date (400 PAYMENT_DATE_INVALID). The date of the VOID line (not before the previous line of the certificate) and of the REFUND operation, if any.',
  })
  @IsOptional()
  @IsLocalDateTime()
  occurredAt?: string | null;
}
