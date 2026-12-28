import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { OpenPayment } from '../../billing/interfaces/open-payment.interface.js';

/** A payment request that waits for the money. */
export class PlatformOpenPaymentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'KL-000123' })
  displayNumber: string;

  @ApiProperty({
    enum: SubscriptionPaymentPurpose,
    enumName: 'SubscriptionPaymentPurpose',
  })
  purpose: SubscriptionPaymentPurpose;

  @ApiPrice()
  amount: string;

  @ApiProperty()
  currency: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  expiresAt: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the payment details were sent; null: not yet',
  })
  detailsSentAt: Date | null;

  static fromPayment(payment: OpenPayment): PlatformOpenPaymentDto {
    return Object.assign(new PlatformOpenPaymentDto(), {
      id: payment.id,
      displayNumber: payment.displayNumber,
      purpose: payment.purpose,
      amount: MoneyUtils.format(payment.amount),
      currency: payment.currency,
      createdAt: payment.createdAt,
      expiresAt: payment.expiresAt,
      detailsSentAt: payment.detailsSentAt,
    });
  }
}
