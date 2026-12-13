import { ApiProperty } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import {
  ApiPrice,
  ApiSignedAmount,
} from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { paymentStatusOf } from '../rules/payment-state.rules.js';
import { PaymentOperationDto } from './payment-operation.dto.js';

export class PaymentSummaryDto {
  @ApiProperty({
    enum: PaymentStatus,
    enumName: 'PaymentStatus',
    description:
      'Derived from amountDue and the active records (certificates included): NOT_REQUIRED (no records, nothing due), NOT_SPECIFIED (no records, something due, payment tracked), NOT_TRACKED (no records, something due, but the visit or sale is not in payment tracking: tracking is DISABLED, or the visit (by startAt) or sale (by occurredAt) is before Location.paymentTrackingSince; show nothing), PAID, UNDERPAID, OVERPAID (records exist; paidAmount compared with amountDue, regardless of tracking).',
  })
  status: PaymentStatus;

  @ApiPrice({ description: 'Amount due now.' })
  amountDue: string;

  @ApiSignedAmount({
    description:
      'Active payments minus active refunds, certificates and bonuses included (cash + card + certificateAmount + bonusAmount).',
  })
  paidAmount: string;

  @ApiSignedAmount({ description: 'Net cash: payments minus refunds.' })
  cashAmount: string;

  @ApiSignedAmount({ description: 'Net card: payments minus refunds.' })
  cardAmount: string;

  @ApiSignedAmount({
    description:
      'Net gift certificates: payments minus refunds to certificates. Not money: reports of money take only cashAmount and cardAmount.',
  })
  certificateAmount: string;

  @ApiSignedAmount({
    description:
      'Net bonuses: payments minus refunds to bonuses (1 bonus = 1 unit of the currency, whole). Not money: reports of money take only cashAmount and cardAmount.',
  })
  bonusAmount: string;

  @ApiProperty({
    type: () => PaymentOperationDto,
    nullable: true,
    description: 'The active payment, null when there is none.',
  })
  payment: PaymentOperationDto | null;

  @ApiProperty({
    type: () => PaymentOperationDto,
    isArray: true,
    description:
      'Active refunds, oldest first. A new payment must cover amountDue plus these refunds.',
  })
  refunds: PaymentOperationDto[];

  static from(
    amountDue: Prisma.Decimal,
    totals: OrderPaymentTotals | null | undefined,
    tracked: boolean,
  ): PaymentSummaryDto {
    const dto = new PaymentSummaryDto();
    dto.status = paymentStatusOf(amountDue, totals, tracked);
    dto.amountDue = MoneyUtils.format(amountDue);
    dto.paidAmount = MoneyUtils.format(totals?.paidAmount);
    dto.cashAmount = MoneyUtils.format(totals?.cashAmount);
    dto.cardAmount = MoneyUtils.format(totals?.cardAmount);
    dto.certificateAmount = MoneyUtils.format(totals?.certificateAmount);
    dto.bonusAmount = MoneyUtils.format(totals?.bonusAmount);
    const codes = totals?.certificateCodes ?? new Map<string, string>();
    dto.payment = totals?.payment
      ? PaymentOperationDto.fromEntity(totals.payment, codes)
      : null;
    dto.refunds = (totals?.refunds ?? []).map((refund) =>
      PaymentOperationDto.fromEntity(refund, codes),
    );
    return dto;
  }
}
