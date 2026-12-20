import { ApiProperty } from '@nestjs/swagger';
import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingServiceCatalog } from '../../services/catalog/interfaces/booking-service-catalog.interface.js';
import { PriceUnit } from '../../services/enums/price-unit.enum.js';
import { servicePriceUnit } from '../../services/rules/service-price-unit.rules.js';
import { ServiceCatalogKind } from '../../services/enums/service-catalog-kind.enum.js';
import { BookingPriceRange } from '../interfaces/booking-price-range.interface.js';
import { BookingPromotionLabelDto } from './booking-promotion-label.dto.js';

export class BookingSetupServiceDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ enum: [ServiceCatalogKind.SERVICE] })
  kind: ServiceCatalogKind.SERVICE;

  @ApiProperty({ type: String, nullable: true })
  categoryId: string | null;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  image: FileResponseDto | null;

  @ApiPrice({ description: 'Base price of the service' })
  price: string;

  @ApiPrice({
    description:
      'Lowest price over the online booking window (location today and the advance window days), surcharges included, among the staff who perform the service; the base price over the window when nobody does',
  })
  priceFrom: string;

  @ApiPrice({
    description:
      'Highest price over the online booking window, surcharges included, among the staff who perform the service; the base price over the window when nobody does',
  })
  priceTo: string;

  @ApiPrice({
    nullable: true,
    description:
      'Cabinet setup only (GET /locations/{locationId}/booking-setup), null in the public one: lowest price-list price among the staff who perform the service in the location (personal price, else level price, else base price) on the location today, no surcharges, no promotions; the base price when nobody does',
  })
  listPriceFrom: string | null;

  @ApiPrice({
    nullable: true,
    description:
      'Cabinet setup only, null in the public one: highest price-list price among the staff who perform the service, no surcharges, no promotions; the base price when nobody does',
  })
  listPriceTo: string | null;

  @ApiProperty({ type: Number })
  durationMinutes: number;

  @ApiProperty({
    enum: ServiceKind,
    enumName: 'ServiceKind',
    description:
      'INDIVIDUAL: visits by appointment. GROUP: classes by a schedule. Never changes.',
  })
  serviceKind: ServiceKind;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'GROUP: seats of a class by default; null for INDIVIDUAL.',
  })
  groupSeats: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'GROUP: seats in one booking; null for INDIVIDUAL.',
  })
  seatsPerBooking: number | null;

  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description:
      'Who performs the service: people or resources. Never changes.',
  })
  performerKind: StaffKind;

  @ApiProperty({
    enum: DurationMode,
    enumName: 'DurationMode',
    description:
      'FIXED: one length, price per visit. RANGE: the guest picks the length, price per hour (price, priceFrom and priceTo are per hour). Never changes.',
  })
  durationMode: DurationMode;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'RANGE: the shortest length in minutes; null for FIXED.',
  })
  durationMinMinutes: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'RANGE: the longest length in minutes; null for FIXED.',
  })
  durationMaxMinutes: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'RANGE: the step of the length in minutes; null for FIXED.',
  })
  durationStepMinutes: number | null;

  @ApiProperty({
    enum: PriceUnit,
    enumName: 'PriceUnit',
    description: 'What the price is for: HOUR for RANGE, VISIT otherwise.',
  })
  priceUnit: PriceUnit;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'How many people may book it together (docs/booking-party-api.md): the online setup caps it at 6, the cabinet setup returns the service limit; null - one person',
  })
  maxPartySize: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Resource only: guests on one resource (2-50); null - one guest.',
  })
  peopleMax: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Guests the price covers; null - all up to peopleMax.',
  })
  peopleIncluded: number | null;

  @ApiPrice({
    nullable: true,
    description:
      'Price of a guest above peopleIncluded (per hour for RANGE); null - none.',
  })
  extraPersonPrice: string | null;

  @ApiProperty({
    type: () => BookingPromotionLabelDto,
    nullable: true,
    description:
      'Label of the promotions that reach it (setup.promotions); null without any.',
  })
  promotion: BookingPromotionLabelDto | null;

  static fromEntity(
    service: BookingServiceCatalog['services'][number],
    range: BookingPriceRange,
  ): BookingSetupServiceDto {
    const dto = new BookingSetupServiceDto();
    dto.id = service.id;
    dto.kind = ServiceCatalogKind.SERVICE;
    dto.categoryId = service.categoryId;
    dto.title = service.title;
    dto.description = service.description;
    dto.image = service.imageFile
      ? FileResponseDto.fromEntity(service.imageFile)
      : null;
    dto.price = MoneyUtils.format(range.listPrice ?? service.price);
    dto.priceFrom = MoneyUtils.format(range.priceFrom);
    dto.priceTo = MoneyUtils.format(range.priceTo);
    dto.listPriceFrom = range.listPriceFrom
      ? MoneyUtils.format(range.listPriceFrom)
      : null;
    dto.listPriceTo = range.listPriceTo
      ? MoneyUtils.format(range.listPriceTo)
      : null;
    dto.promotion = BookingPromotionLabelDto.fromLabel(range.promotion);
    dto.durationMinutes = service.durationMinutes;
    dto.serviceKind = service.kind;
    dto.groupSeats = service.groupSeats;
    dto.seatsPerBooking = service.seatsPerBooking;
    dto.performerKind = service.performerKind;
    dto.durationMode = service.durationMode;
    dto.durationMinMinutes = service.durationMinMinutes;
    dto.durationMaxMinutes = service.durationMaxMinutes;
    dto.durationStepMinutes = service.durationStepMinutes;
    dto.priceUnit = servicePriceUnit(service.durationMode);
    dto.maxPartySize = service.maxPartySize;
    dto.peopleMax = service.peopleMax;
    dto.peopleIncluded = service.peopleIncluded;
    dto.extraPersonPrice = service.extraPersonPrice
      ? MoneyUtils.format(service.extraPersonPrice)
      : null;
    return dto;
  }
}
