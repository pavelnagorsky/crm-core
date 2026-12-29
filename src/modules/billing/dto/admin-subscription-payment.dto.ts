import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMoneyCalculator } from '../compute/payment-money.calculator.js';
import { PaymentAction } from '../enums/payment-action.enum.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';
import { PaymentCardDto } from './payment-card.dto.js';
import { PaymentDocumentDto } from './payment-document.dto.js';
import { PaymentRefundDto } from './payment-refund.dto.js';
import { SubscriptionPaymentDto } from './subscription-payment.dto.js';
import { UnresolvedMoneyDto } from './unresolved-money.dto.js';

export class AdminSubscriptionPaymentDto extends SubscriptionPaymentDto {
  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty({ type: String, nullable: true })
  brandName: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  planId: string | null;

  @ApiProperty({ type: String, nullable: true })
  adminNote: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt: Date | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the payment details were sent to the client',
  })
  detailsSentAt: Date | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  createdById: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  confirmedById: string | null;

  @ApiProperty({
    type: () => PaymentCardDto,
    nullable: true,
    description: 'null: not paid by card or the number is not known',
  })
  card: PaymentCardDto | null;

  @ApiPrice({
    description: 'What has been returned, by us or not; «0.00»: nothing',
  })
  refundedAmount: string;

  @ApiProperty({
    type: () => PaymentRefundDto,
    isArray: true,
    description: 'The oldest first',
  })
  refunds: PaymentRefundDto[];

  @ApiProperty({
    type: () => UnresolvedMoneyDto,
    isArray: true,
    description: 'Money nobody has decided about, the oldest first',
  })
  unresolvedMoney: UnresolvedMoneyDto[];

  @ApiProperty({
    enum: PaymentAction,
    enumName: 'PaymentAction',
    isArray: true,
    description: 'What can be done about a paid payment',
  })
  actions: PaymentAction[];

  @ApiProperty({
    type: () => PaymentDocumentDto,
    isArray: true,
    description: 'What can be downloaded',
  })
  documents: PaymentDocumentDto[];

  static fromAdmin(
    payment: PaymentWithMoney,
    brandName: string | null,
  ): AdminSubscriptionPaymentDto {
    return Object.assign(
      SubscriptionPaymentDto.fill(new AdminSubscriptionPaymentDto(), payment),
      {
        brandId: payment.brandId,
        brandName,
        planId: payment.planId,
        adminNote: payment.adminNote,
        confirmedAt: payment.confirmedAt,
        detailsSentAt: payment.detailsSentAt,
        createdById: payment.createdById,
        confirmedById: payment.confirmedById,
        card: PaymentMoneyCalculator.card(payment),
        refundedAmount: MoneyUtils.format(
          PaymentMoneyCalculator.returned(payment),
        ),
        refunds: payment.refunds.map(PaymentRefundDto.fromEntity),
        unresolvedMoney: PaymentMoneyCalculator.unresolved(payment).map(
          (money) => UnresolvedMoneyDto.of(money, payment),
        ),
        documents: PaymentDocumentDto.listOf(payment),
        actions: PaymentMoneyCalculator.actions(payment),
      },
    );
  }
}
