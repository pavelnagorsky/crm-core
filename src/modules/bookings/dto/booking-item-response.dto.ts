import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { isHourlyItem } from '../utils/booking-item-hourly.js';
import { BookingItemWithAdjustments } from '../interfaces/booking-item-with-adjustments.interface.js';
import { itemDiscount } from '../rules/booking-item-discount.rules.js';
import { BookingItemAdjustmentResponseDto } from './booking-item-adjustment-response.dto.js';
import { BookingItemDiscountChoiceResponseDto } from './booking-item-discount-choice-response.dto.js';
import { BookingLineAbonementDto } from './booking-line-abonement.dto.js';
import { AbonementChoiceMode } from '../../pricing/engine/enums/abonement-choice-mode.enum.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';

export class BookingItemResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  serviceId: string;

  @ApiProperty({ type: String })
  serviceTitle: string;

  @ApiProperty({
    type: Number,
    description:
      'Stage of the line (docs/booking-stages-api.md): lines of one stage start together',
  })
  stage: number;

  @ApiProperty({
    type: Boolean,
    description:
      'The contact\'s own line (docs/booking-party-api.md); false - a guest of the company, without abonement and client promotions',
  })
  clientShare: boolean;

  @ApiProperty({ type: Number })
  serviceDuration: number;

  @ApiProperty({
    type: Boolean,
    description:
      'The service of the line is booked by the hour (durationMode RANGE): its length is chosen and it can be extended. Read from the service, so it holds while the catalog loads and after the service left it',
  })
  hourly: boolean;

  @ApiProperty({
    type: Number,
    minimum: 1,
    description:
      'Guests on a resource line (docs/resources-rental-tech.md, 6), e.g. a sauna for 6 people; 1 on every other line',
  })
  people: number;

  @ApiPrice({
    description:
      'Catalog price; for a fixed-price bundle, its share of the bundle price',
  })
  basePrice: string;

  @ApiPrice({ description: 'Price for the assigned staff member' })
  staffPrice: string;

  @ApiPrice({ description: 'Price list price: staff price with surcharges' })
  listPrice: string;

  @ApiPrice({ description: 'Discount from the price list price' })
  discountTotal: string;

  @ApiPrice({ description: 'listPrice - discountTotal' })
  chargedPrice: string;

  @ApiPrice({ nullable: true })
  customPrice: string | null;

  @ApiProperty({
    type: () => BookingItemAdjustmentResponseDto,
    isArray: true,
    description:
      'Price layers from basePrice to chargedPrice: level or personal price, surcharges, rounding, discount',
  })
  adjustments: BookingItemAdjustmentResponseDto[];

  @ApiProperty({
    type: () => BookingItemAdjustmentResponseDto,
    nullable: true,
    description:
      'The PROMOTION or CLIENT_DISCOUNT layer of adjustments; null without a discount',
  })
  discount: BookingItemAdjustmentResponseDto | null;

  @ApiProperty({
    type: () => BookingItemDiscountChoiceResponseDto,
    nullable: true,
    description:
      'The discount picked in the booking dialog, kept when the booking is priced again; null = AUTO (the best one). A picked promotion that no longer applies at a new time is reset to null on repricing',
  })
  discountChoice: BookingItemDiscountChoiceResponseDto | null;

  @ApiProperty({
    type: () => BookingLineAbonementDto,
    nullable: true,
    description:
      'The abonement that pays for the item (chargedPrice 0; popover "Paid by the abonement, visit 8 of 10"); remaining - visits of the counter not written off yet. Null - the item goes at its price',
  })
  abonement: BookingLineAbonementDto | null;

  @ApiProperty({
    enum: AbonementChoiceMode,
    enumName: 'AbonementChoiceMode',
    description:
      'The abonement choice kept when the booking is priced again: AUTO, NONE (without an abonement, also after the abonement was frozen, transferred or refunded) or ACCOUNT',
  })
  abonementChoice: AbonementChoiceMode;

  @ApiProperty({ type: String })
  staffId: string;

  @ApiProperty({ type: String })
  staffName: string;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description:
      'Who performs the line, as it was booked: a person or a resource (a table, a sauna - the location word). Never changes',
  })
  staffKind: StaffKind;

  @ApiProperty({ type: Date })
  startAt: Date;

  @ApiProperty({ type: Date })
  endAt: Date;

  @ApiProperty({
    type: Boolean,
    description:
      'A service added to a bundle visit (bundleId of the booking): priced on its own, not part of the bundle.',
  })
  outsideBundle: boolean;

  static fromEntity(item: BookingItemWithAdjustments): BookingItemResponseDto {
    const dto = new BookingItemResponseDto();
    dto.id = item.id;
    dto.serviceId = item.serviceId;
    dto.serviceTitle = item.serviceTitle;
    dto.stage = item.stage;
    dto.clientShare = item.clientShare;
    dto.serviceDuration = item.serviceDuration;
    dto.hourly = isHourlyItem(item);
    dto.people = item.people;
    dto.outsideBundle = item.outsideBundle;
    dto.basePrice = MoneyUtils.format(item.basePrice);
    dto.staffPrice = MoneyUtils.format(item.staffPrice);
    dto.listPrice = MoneyUtils.format(item.listPrice);
    dto.discountTotal = MoneyUtils.format(item.discountTotal);
    dto.chargedPrice = MoneyUtils.format(item.chargedPrice);
    dto.customPrice =
      item.customPrice == null ? null : MoneyUtils.format(item.customPrice);
    dto.adjustments = (item.priceAdjustments ?? []).map((adjustment) =>
      BookingItemAdjustmentResponseDto.fromEntity(adjustment),
    );
    const discount = itemDiscount(item.priceAdjustments);
    dto.discount =
      discount === null
        ? null
        : BookingItemAdjustmentResponseDto.fromEntity(discount);
    dto.discountChoice = BookingItemDiscountChoiceResponseDto.fromItem(item);
    const counter = item.abonementCounter;
    dto.abonement =
      item.abonementAccountId &&
      item.abonementCounterId &&
      item.abonementVisitPrice &&
      counter
        ? Object.assign(new BookingLineAbonementDto(), {
            accountId: item.abonementAccountId,
            counterId: item.abonementCounterId,
            name: counter.account.name,
            visitPrice: MoneyUtils.format(item.abonementVisitPrice),
            remaining: counter.balance,
            total: counter.initialVisits,
            validUntil:
              counter.account.validUntil === null
                ? null
                : TimeUtils.dateOnlyStr(counter.account.validUntil),
          })
        : null;
    dto.abonementChoice =
      (item.abonementChoice as AbonementChoiceMode | null) ??
      AbonementChoiceMode.AUTO;
    dto.staffId = item.staffId;
    dto.staffName = item.staffName;
    dto.staffKind = item.staffKind;
    dto.startAt = item.startAt;
    dto.endAt = item.endAt;
    return dto;
  }
}
