import { ApiProperty } from '@nestjs/swagger';
import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  IsOptionalPrice,
  IsPrice,
} from '../../../../shared/decorators/is-price.decorator.js';
import { ServiceStatus } from '../../enums/service-status.enum.js';

export class CreateServiceDto {
  @ApiProperty({
    enum: StaffKind,
    enumName: 'StaffKind',
    description:
      'Who performs the service: people or resources. Never changes; a new service of resources goes to every active resource.',
  })
  @IsEnum(StaffKind)
  performerKind: StaffKind;

  @ApiProperty({
    enum: DurationMode,
    enumName: 'DurationMode',
    description:
      'FIXED: one length and a price per visit. RANGE: the guest picks the length, the price is per hour. Never changes.',
  })
  @IsEnum(DurationMode)
  durationMode: DurationMode;

  @ApiProperty({
    enum: ServiceKind,
    enumName: 'ServiceKind',
    required: false,
    default: ServiceKind.INDIVIDUAL,
    description:
      'INDIVIDUAL: visits by appointment. GROUP: classes by a schedule, needs the GROUPS feature of the location, people as performers and a FIXED length. Never changes.',
  })
  @IsOptional()
  @IsEnum(ServiceKind)
  serviceKind?: ServiceKind;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 1,
    maximum: 200,
    description: 'GROUP only, required: seats of a class by default',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  groupSeats?: number;

  @ApiProperty({
    type: Number,
    required: false,
    minimum: 1,
    maximum: 20,
    description: 'GROUP only: seats in one booking; 1 when omitted',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  seatsPerBooking?: number;

  @ApiProperty({ type: String, maxLength: 150 })
  @IsString()
  @MaxLength(150)
  title: string;

  @ApiProperty({
    type: String,
    maxLength: 2000,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsUUID()
  imageFileId?: string;

  @IsPrice()
  price: string;

  @ApiProperty({
    type: Number,
    description: 'Duration in minutes; for RANGE the default length',
  })
  @IsInt()
  @Min(1)
  durationMinutes: number;

  @ApiProperty({
    type: Number,
    required: false,
    description: 'RANGE only: the shortest length in minutes, a multiple of 5',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationMinMinutes?: number;

  @ApiProperty({
    type: Number,
    required: false,
    description: 'RANGE only: the longest length in minutes, up to 1440',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationMaxMinutes?: number;

  @ApiProperty({
    type: Number,
    required: false,
    enum: [15, 30, 60],
    description: 'RANGE only: the step of the length in minutes',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationStepMinutes?: number;

  @ApiProperty({
    type: Number,
    required: false,
    default: 0,
    description: 'Buffer time in minutes after service',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  bufferMinutes?: number;

  @ApiProperty({
    enum: ServiceStatus,
    enumName: 'ServiceStatus',
    required: false,
    default: ServiceStatus.ACTIVE,
  })
  @IsOptional()
  @IsEnum(ServiceStatus)
  status?: ServiceStatus;

  @ApiProperty({ type: Number, required: false, default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    maximum: 365,
    description:
      'Remind about a repeat visit after this many days, for the repeat visit mailing; null - no reminder.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  repeatIntervalDays?: number | null;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 2,
    maximum: 20,
    description:
      'Maximum number of people: one booking can hold several people up to this number; null - one person only.',
  })
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(20)
  maxPartySize?: number | null;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 2,
    maximum: 50,
    description:
      'Resource only: guests on one resource, up to this number; null - one guest.',
  })
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(50)
  peopleMax?: number | null;

  @ApiProperty({
    type: Number,
    required: false,
    nullable: true,
    minimum: 1,
    description:
      'Guests the price covers (1 to peopleMax); null - all up to peopleMax.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  peopleIncluded?: number | null;

  @IsOptionalPrice(
    'Price of a guest above peopleIncluded: per guest per hour for RANGE, per guest for FIXED. Required when some guests are not included.',
  )
  extraPersonPrice?: string | null;
}
