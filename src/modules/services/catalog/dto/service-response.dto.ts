import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../../shared/decorators/api-decimal.decorator.js';
import { FileResponseDto } from '../../../../shared/dto/file-response.dto.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PriceUnit } from '../../enums/price-unit.enum.js';
import { servicePriceUnit } from '../../rules/service-price-unit.rules.js';
import { ServiceStatus } from '../../enums/service-status.enum.js';
import { ServiceWithStaffCount } from '../interfaces/service-with-staff-count.interface.js';

export class ServiceResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  locationId: string;

  @ApiProperty({ type: String, nullable: true })
  categoryId: string | null;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  image: FileResponseDto | null;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, nullable: true })
  description: string | null;

  @ApiPrice()
  price: string;

  @ApiProperty({ type: Number })
  durationMinutes: number;

  @ApiProperty({ type: Number })
  bufferMinutes: number;

  @ApiProperty({ enum: ServiceStatus, enumName: 'ServiceStatus' })
  status: ServiceStatus;

  @ApiProperty({ type: Boolean })
  hasNoStaff: boolean;

  @ApiProperty({ type: Number })
  sortOrder: number;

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

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  static fromEntity(service: ServiceWithStaffCount): ServiceResponseDto {
    const dto = new ServiceResponseDto();
    dto.id = service.id;
    dto.locationId = service.locationId;
    dto.categoryId = service.categoryId;
    dto.image = service.imageFile
      ? FileResponseDto.fromEntity(service.imageFile)
      : null;
    dto.title = service.title;
    dto.description = service.description;
    dto.price = MoneyUtils.format(service.price);
    dto.durationMinutes = service.durationMinutes;
    dto.bufferMinutes = service.bufferMinutes;
    dto.status = service.status;
    dto.hasNoStaff = service._count.staffServices === 0;
    dto.sortOrder = service.sortOrder;
    dto.repeatIntervalDays = service.repeatIntervalDays;
    dto.maxPartySize = service.maxPartySize;
    dto.peopleMax = service.peopleMax;
    dto.peopleIncluded = service.peopleIncluded;
    dto.extraPersonPrice = service.extraPersonPrice
      ? MoneyUtils.format(service.extraPersonPrice)
      : null;
    dto.serviceKind = service.kind;
    dto.groupSeats = service.groupSeats;
    dto.seatsPerBooking = service.seatsPerBooking;
    dto.performerKind = service.performerKind;
    dto.durationMode = service.durationMode;
    dto.durationMinMinutes = service.durationMinMinutes;
    dto.durationMaxMinutes = service.durationMaxMinutes;
    dto.durationStepMinutes = service.durationStepMinutes;
    dto.priceUnit = servicePriceUnit(service.durationMode);
    dto.createdAt = service.createdAt;
    dto.updatedAt = service.updatedAt;
    return dto;
  }
}
