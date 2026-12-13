import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RefundSplitPreview } from '../interfaces/refund-split-preview.interface.js';
import { PaymentPartDto } from './payment-part.dto.js';

/** How a refund of an amount would go back, before it is made. */
export class RefundSplitDto {
  @ApiProperty({
    type: () => PaymentPartDto,
    isArray: true,
    description:
      'Certificates first (each at most what it paid net of its refunds), then bonuses (whole, at most what they paid net), then card up to the card paid net, then cash. Cover at most refundableAmount. Empty where the sale location does not track payments.',
  })
  parts: PaymentPartDto[];

  @ApiPrice({
    nullable: true,
    description:
      'What the payment marks brought in net of their refunds. It caps only the refund of the payments section (POST orders/:orderId/refunds): more is refused with 409 PAYMENT_REFUND_EXCEEDS_PAID { paidAmount }. A certificate void or an abonement refund is capped by the balance or the price, never by the marks. Null where the sale location does not track payments.',
  })
  refundableAmount: string | null;

  @ApiPrice({
    nullable: true,
    description:
      'The part of the amount no payment mark covers. A certificate void or an abonement refund gives it back with no journal record (every sale is paid, marks are optional); the refund of the payments section refuses it. "0.00" when the marks cover it all. Null where the sale location does not track payments.',
  })
  unmarkedAmount: string | null;

  static fromPreview(preview: RefundSplitPreview | null): RefundSplitDto {
    const dto = new RefundSplitDto();
    dto.parts = preview ? refundPartDtos(preview) : [];
    dto.refundableAmount = preview ? MoneyUtils.format(preview.refundable) : null;
    dto.unmarkedAmount = preview ? MoneyUtils.format(preview.unmarked) : null;
    return dto;
  }
}

/** The parts of a split as payment parts of the API. */
export function refundPartDtos(preview: RefundSplitPreview): PaymentPartDto[] {
  return preview.parts.map((part) =>
    PaymentPartDto.fromEntity(
      { method: part.method, amount: part.amount, accountId: part.accountId ?? null },
      preview.certificateCodes,
    ),
  );
}
