import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PriceUnit } from '../../enums/price-unit.enum.js';
import { servicePriceUnit } from '../../rules/service-price-unit.rules.js';
import { ServiceCatalogKind } from '../../enums/service-catalog-kind.enum.js';
import { ServiceCatalogServiceItem } from '../interfaces/service-catalog-service-item.interface.js';
import { ServiceCatalogItemBaseDto } from './service-catalog-item-base.dto.js';

export class ServiceCatalogServiceItemDto extends ServiceCatalogItemBaseDto {
  @ApiProperty({ enum: [ServiceCatalogKind.SERVICE] })
  declare kind: ServiceCatalogKind.SERVICE;

  @ApiProperty({ type: Number })
  bufferMinutes: number;

  @ApiProperty({ type: Boolean })
  hasNoStaff: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Remind about a repeat visit after this many days; null - no reminder.',
  })
  repeatIntervalDays: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Maximum number of people (2-20); null - one person only.',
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
      'FIXED: one length, price per visit. RANGE: the guest picks the length, price per hour. Never changes.',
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

  static fromEntity(
    item: ServiceCatalogServiceItem,
  ): ServiceCatalogServiceItemDto {
    const dto = new ServiceCatalogServiceItemDto();
    ServiceCatalogItemBaseDto.assign(dto, item);
    dto.bufferMinutes = item.bufferMinutes;
    dto.hasNoStaff = item.hasNoStaff;
    dto.repeatIntervalDays = item.repeatIntervalDays;
    dto.maxPartySize = item.maxPartySize;
    dto.peopleMax = item.peopleMax;
    dto.peopleIncluded = item.peopleIncluded;
    dto.extraPersonPrice = item.extraPersonPrice
      ? MoneyUtils.format(item.extraPersonPrice)
      : null;
    dto.serviceKind = item.serviceKind;
    dto.groupSeats = item.groupSeats;
    dto.seatsPerBooking = item.seatsPerBooking;
    dto.performerKind = item.performerKind;
    dto.durationMode = item.durationMode;
    dto.durationMinMinutes = item.durationMinMinutes;
    dto.durationMaxMinutes = item.durationMaxMinutes;
    dto.durationStepMinutes = item.durationStepMinutes;
    dto.priceUnit = servicePriceUnit(item.durationMode);
    return dto;
  }
}
