import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';

/** Money given back with a product return. Amount and date come from the return. */
export class OrderReturnRefundDto {
  @ApiProperty({
    enum: PaymentMethod,
    enumName: 'PaymentMethod',
    description:
      'CERTIFICATE gives the money back to the certificate accountId: a product paid with a certificate is not refunded in cash.',
  })
  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'The certificate of a CERTIFICATE refund: required with it, not allowed otherwise (400 VALIDATION_ERROR { field: accountId }).',
  })
  @IsOptional()
  @IsUUID()
  accountId?: string | null;
}
