import { ApiProperty } from '@nestjs/swagger';
import { Payment } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';

export class PaymentPartDto {
  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod' })
  method: PaymentMethod;

  @ApiPrice({ description: 'Positive amount of this record; whole for BONUS (bonuses).' })
  amount: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The loyalty account of a CERTIFICATE (the certificate) or BONUS (the bonus account of the client) record; null for cash and card.',
  })
  accountId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'K7M-4QX2',
    description: 'Code of the certificate with the hyphen; null for bonuses, cash and card.',
  })
  certificateCode: string | null;

  static fromEntity(
    payment: Pick<Payment, 'method' | 'amount' | 'accountId'>,
    certificateCodes: ReadonlyMap<string, string> = new Map(),
  ): PaymentPartDto {
    const dto = new PaymentPartDto();
    dto.method = payment.method;
    dto.amount = MoneyUtils.format(payment.amount);
    dto.accountId = payment.accountId ?? null;
    dto.certificateCode = payment.accountId
      ? (certificateCodes.get(payment.accountId) ?? null)
      : null;
    return dto;
  }
}
