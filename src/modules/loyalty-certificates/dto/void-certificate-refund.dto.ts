import { ApiProperty } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';
import { IsLocalDateTime } from '../../../shared/time/decorators/is-local-date-time.validator.js';

/** Money given back to the buyer when a certificate is voided. The method is not asked. */
export class VoidCertificateRefundDto {
  @IsPositivePrice(
    'Greater than 0 and at most the balance (409 CERTIFICATE_REFUND_EXCEEDS_BALANCE). Where the sale location tracks payments, also at most what the sale order brought in net of its refunds (409 PAYMENT_REFUND_EXCEEDS_PAID { paidAmount }); the refund goes to its payments split by how it was paid (certificates, then card, then cash; GET refund-split shows it). Written on the VOID line as refundAmount in both cases.',
  )
  amount: string;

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
