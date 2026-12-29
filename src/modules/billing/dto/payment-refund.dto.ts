import { ApiProperty } from '@nestjs/swagger';
import {
  PaymentRefund,
  PaymentRefundAccess,
  PaymentRefundReason,
  PaymentRefundState,
} from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';

/** A refund as an administrator sees it. */
export class PaymentRefundDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: PaymentRefundState, enumName: 'PaymentRefundState' })
  state: PaymentRefundState;

  @ApiProperty({ enum: PaymentRefundReason, enumName: 'PaymentRefundReason' })
  reason: PaymentRefundReason;

  @ApiProperty({ enum: PaymentRefundAccess, enumName: 'PaymentRefundAccess' })
  access: PaymentRefundAccess;

  @ApiPrice()
  amount: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: String,
    format: 'date',
    description: 'The day of the letter of the client',
  })
  requestedOn: string;

  @ApiProperty({ type: String, nullable: true })
  comment: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The document of a refund made by hand',
  })
  reference: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The exclusive end of the access before the refund',
  })
  endsBefore: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endsAfter: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'null: the payment company has not told how it ended',
  })
  finishedAt: Date | null;

  static fromEntity(refund: PaymentRefund): PaymentRefundDto {
    return Object.assign(new PaymentRefundDto(), {
      id: refund.id,
      state: refund.state,
      reason: refund.reason,
      access: refund.access,
      amount: MoneyUtils.format(refund.amount),
      currency: refund.currency,
      requestedOn: refund.requestedOn.toISOString().slice(0, 10),
      comment: refund.comment,
      reference: refund.reference,
      endsBefore: refund.endsBefore,
      endsAfter: refund.endsAfter,
      createdAt: refund.createdAt,
      finishedAt: refund.finishedAt,
    });
  }
}
