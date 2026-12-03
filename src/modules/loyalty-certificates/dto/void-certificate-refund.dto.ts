import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';

/** Money given back to the buyer when a certificate is voided. */
export class VoidCertificateRefundDto {
  @IsPositivePrice(
    'Greater than 0, at most the balance (409 CERTIFICATE_REFUND_EXCEEDS_BALANCE) and what this method brought the sale order (409 PAYMENT_REFUND_EXCEEDS_PAID).',
  )
  amount: string;

  @ApiProperty({ enum: CertificateRefundMethod, enumName: 'CertificateRefundMethod' })
  @IsEnum(CertificateRefundMethod)
  method: CertificateRefundMethod;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    example: '2026-11-20T10:00:00',
    description:
      'Local datetime of the sale location without offset; omitted: now. Same limits as a payment date (400 PAYMENT_DATE_INVALID).',
  })
  @IsOptional()
  @IsLocalDateTime()
  occurredAt?: string | null;
}
