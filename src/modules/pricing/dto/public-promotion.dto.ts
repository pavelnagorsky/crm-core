import { ApiProperty } from '@nestjs/swagger';
import { PriceValueType, PromotionClientFilter } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PublicPromotionView } from '../interfaces/public-promotion-view.interface.js';

/** A promotion on the booking page and in the widget; a promo code is never returned. */
export class PublicPromotionDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  publicName: string;

  @ApiProperty({ type: String, nullable: true })
  publicDescription: string | null;

  @ApiProperty({ enum: PriceValueType, enumName: 'PriceValueType' })
  valueType: PriceValueType;

  @ApiPrice({ description: 'Percent or amount by valueType.' })
  value: string;

  @ApiProperty({
    enum: PromotionClientFilter,
    enumName: 'PromotionClientFilter',
  })
  clientFilter: PromotionClientFilter;

  @ApiProperty({
    type: Boolean,
    description: 'Works only with its promo code (the code is not shown).',
  })
  requiresCode: boolean;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Conditions as clients read them.',
  })
  conditions: string[];

  @ApiProperty({ type: String, example: 'Скидка 5 BYN' })
  sizeText: string;

  @ApiProperty({
    type: String,
    example: 'на каждую услугу',
    description: 'What the discount is taken from; continues sizeText.',
  })
  scopeText: string;

  @ApiPrice({
    nullable: true,
    description: 'Visit total the promotion needs, else null.',
  })
  minVisitTotal: string | null;

  @ApiProperty({
    type: String,
    isArray: true,
    description:
      'Conditions without the size and the minimum total, for an offer that shows them on their own.',
  })
  terms: string[];

  static fromView(view: PublicPromotionView): PublicPromotionDto {
    return PublicPromotionDto.fill(new PublicPromotionDto(), view);
  }

  protected static fill<T extends PublicPromotionDto>(
    dto: T,
    view: PublicPromotionView,
  ): T {
    dto.id = view.id;
    dto.publicName = view.publicName;
    dto.publicDescription = view.publicDescription;
    dto.valueType = view.valueType;
    dto.value = MoneyUtils.format(view.value);
    dto.clientFilter = view.clientFilter;
    dto.requiresCode = view.requiresCode;
    dto.conditions = view.conditions;
    dto.sizeText = view.sizeText;
    dto.scopeText = view.scopeText;
    dto.minVisitTotal =
      view.minVisitTotal === null ? null : MoneyUtils.format(view.minVisitTotal);
    dto.terms = view.terms;
    return dto;
  }
}
