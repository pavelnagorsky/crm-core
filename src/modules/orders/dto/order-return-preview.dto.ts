import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentPartDto } from '../../payments/dto/payment-part.dto.js';
import { refundPartDtos } from '../../payments/dto/refund-split.dto.js';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';
import { OrderReturnPreview } from '../interfaces/order-return-preview.interface.js';
import { OrderReturnBonusDto } from './order-return-bonus.dto.js';
import { OrderReturnPreviewItemDto } from './order-return-preview-item.dto.js';

export class OrderReturnPreviewDto {
  @ApiProperty({ type: () => OrderReturnPreviewItemDto, isArray: true })
  items: OrderReturnPreviewItemDto[];

  @ApiPrice({ description: 'Sum of lineTotal: the amount to return' })
  totalAmount: string;

  @ApiPrice({
    description:
      'Money the return gives back: the return total, every sale is paid. The part the payment marks cover goes to the journal (refundParts), the rest goes back with no record (refundUnmarkedAmount).',
  })
  refundAmount: string;

  @ApiProperty({
    type: () => PaymentPartDto,
    isArray: true,
    description:
      'The marked part of refundAmount (what the payment marks brought beyond the amount due after the return), split by how the order was paid: certificates first, then card up to the card paid net of card refunds, then cash. Cover at most what the marks brought in net of their refunds; empty when nothing is marked.',
  })
  refundParts: PaymentPartDto[];

  @ApiPrice({
    description:
      'The part of refundAmount no payment mark covers: it goes back with no journal record, like the unmarked payment had none. "0.00" when the marks cover it all, and where the location does not track payments (refundParts then hold certificates only).',
  })
  refundUnmarkedAmount: string;

  @ApiProperty({
    type: () => OrderReturnBonusDto,
    nullable: true,
    description:
      'Bonuses the return takes back from the accrual for the purchase; null - the purchase earned no bonuses. Show the line when remove > 0: removable < remove means the rest was already spent.',
  })
  bonus: OrderReturnBonusDto | null;

  static fromPreview(preview: OrderReturnPreview): OrderReturnPreviewDto {
    const dto = new OrderReturnPreviewDto();
    dto.items = preview.items.map((item) =>
      Object.assign(new OrderReturnPreviewItemDto(), {
        orderItemId: item.orderItemId,
        quantity: QuantityUtils.format(item.quantity),
        lineSubtotal: MoneyUtils.format(item.lineSubtotal),
        discountTotal: MoneyUtils.format(item.discountTotal),
        lineTotal: MoneyUtils.format(item.lineTotal),
      }),
    );
    dto.totalAmount = MoneyUtils.format(preview.totalAmount);
    dto.refundAmount = MoneyUtils.format(preview.refundAmount);
    dto.refundParts = preview.refundSplit ? refundPartDtos(preview.refundSplit) : [];
    dto.refundUnmarkedAmount = MoneyUtils.format(
      preview.refundSplit?.unmarked ?? MoneyUtils.decimal(0),
    );
    dto.bonus = preview.bonus
      ? Object.assign(new OrderReturnBonusDto(), preview.bonus)
      : null;
    return dto;
  }
}
