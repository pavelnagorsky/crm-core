import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import {
  Allow,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsOptionalPrice } from '../../../../shared/decorators/is-price.decorator.js';

export class UpdateServiceDto {
  /** Kept only to answer 400 SERVICE_PERFORMER_KIND_LOCKED: the kind of performers never changes. */
  @ApiHideProperty()
  @Allow()
  performerKind?: unknown;

  @ApiProperty({ type: String, maxLength: 150, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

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

  @IsOptionalPrice()
  price?: string;

  @ApiProperty({ type: Number, required: false })
  @IsOptional()
  @IsInt()
  @Min(1)
  durationMinutes?: number;

  @ApiProperty({ type: Number, required: false })
  @IsOptional()
  @IsInt()
  @Min(0)
  bufferMinutes?: number;

  @ApiProperty({ type: Number, required: false })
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
