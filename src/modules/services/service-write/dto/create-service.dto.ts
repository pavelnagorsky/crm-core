import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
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
import { IsPrice } from '../../../../shared/decorators/is-price.decorator.js';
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

  @ApiProperty({ type: Number, description: 'Duration in minutes' })
  @IsInt()
  @Min(1)
  durationMinutes: number;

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
      '«Напомнить о повторе через, дней» for the «Пора повторить» mailing; null - no reminder.',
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
      '«Сколько человек, до»: one booking can hold several people up to this number; null - one person only.',
  })
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(20)
  maxPartySize?: number | null;
}
