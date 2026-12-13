import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingPricingResult } from '../interfaces/booking-pricing-result.interface.js';
import { PromoCodeResultDto } from '../../pricing/dto/promo-code-result.dto.js';
import { BookingPricingItemResponseDto } from './booking-pricing-item-response.dto.js';

export class BookingPricingResponseDto {
  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  bundleId: string | null;

  @ApiProperty({ type: String, nullable: true })
  bundleTitle: string | null;

  @ApiPrice()
  serviceTotal: string;

  @ApiPrice()
  productTotal: string;

  @ApiPrice()
  listTotalAmount: string;

  @ApiPrice()
  subtotalAmount: string;

  @ApiPrice({
    description:
      'Discounts of all lines (promotions, the client discount); listTotalAmount - discountTotal = totalAmount without custom prices.',
  })
  discountTotal: string;

  @ApiPrice()
  totalAmount: string;

  @ApiProperty({ type: () => BookingPricingItemResponseDto, isArray: true })
  items: BookingPricingItemResponseDto[];

  @ApiProperty({
    type: () => PromoCodeResultDto,
    nullable: true,
    description: 'What the promo code of the request did; null without one.',
  })
  promoCode: PromoCodeResultDto | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Online with X-Phone-Token of clientPhone: the most bonuses the client may pay for this booking (whole, min of the balance and the program limit); 0 when no line may be paid with bonuses. Null in the cabinet, without the token, with the program off or no bonuses on the balance.',
  })
  bonusMaxAmount: number | null;

  static fromResult(result: BookingPricingResult): BookingPricingResponseDto {
    return Object.assign(new BookingPricingResponseDto(), {
      currency: result.currency,
      bundleId: result.bundleId,
      bundleTitle: result.bundleTitle,
      serviceTotal: MoneyUtils.format(result.serviceTotal),
      productTotal: MoneyUtils.format(result.productTotal),
      listTotalAmount: MoneyUtils.format(result.listTotalAmount),
      subtotalAmount: MoneyUtils.format(result.subtotalAmount),
      discountTotal: MoneyUtils.format(result.discountTotal),
      totalAmount: MoneyUtils.format(result.totalAmount),
      items: result.items.map((line) =>
        BookingPricingItemResponseDto.fromLine(line, result.cabinet),
      ),
      promoCode: PromoCodeResultDto.fromResult(result.promoCode),
      bonusMaxAmount: result.bonusMaxAmount,
    });
  }
}
