import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsEnum,
  IsOptional,
  IsNotEmpty,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_CHANNEL_LOCATIONS } from '../constants/channel-locations.constants.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { BookingPageScope } from '../enums/booking-page-scope.enum.js';
import { Trim, TrimLower, TrimToNull } from '../decorators/trim.decorator.js';
import { BookingChannelAnalyticsDto } from './booking-channel-analytics.dto.js';
import { BookingFormConfigDto } from './booking-form-config.dto.js';

export class SaveBookingPageDto extends BookingChannelAnalyticsDto {
  @ApiProperty({ type: String, maxLength: 80 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  title: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: 120,
    description:
      'Public H1 as plain text. Required; trimmed; blank becomes null.',
  })
  @TrimToNull()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(120)
  heading: string | null;

  @ApiProperty({ type: String, maxLength: 48, example: 'north-salon' })
  @TrimLower()
  @IsString()
  @MaxLength(48)
  @Matches(regularExpressions.bookingPageSlug, {
    message: 'slug must be lowercase letters, digits, and single hyphens',
  })
  slug: string;

  @ApiProperty({ type: String, maxLength: 120 })
  @Trim()
  @IsString()
  @MaxLength(120)
  tagline: string;

  @ApiProperty({ type: String, maxLength: 20000 })
  @Trim()
  @IsString()
  @MaxLength(20000)
  html: string;

  @ApiProperty({ type: String, maxLength: 70 })
  @Trim()
  @IsString()
  @MaxLength(70)
  metaTitle: string;

  @ApiProperty({ type: String, maxLength: 160 })
  @Trim()
  @IsString()
  @MaxLength(160)
  metaDescription: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  coverFileId: string | null;

  @ApiProperty({
    enum: BookingPageScope,
    enumName: 'BookingPageScope',
    required: false,
    default: BookingPageScope.LOCATION,
    description: 'POST only: a page of one location or the network page of the brand. Ignored on PUT.',
  })
  @IsOptional()
  @IsEnum(BookingPageScope)
  scope?: BookingPageScope;

  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    required: false,
    description:
      'NETWORK only and required there: two or more unique active locations of the brand, in their order. Forbidden for LOCATION.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CHANNEL_LOCATIONS)
  @IsUUID('all', { each: true })
  locationIds?: string[];

  @ApiProperty({ type: () => BookingFormConfigDto })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => BookingFormConfigDto)
  form: BookingFormConfigDto;
}
