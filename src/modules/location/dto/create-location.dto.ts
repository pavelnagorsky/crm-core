import { WAITLIST_CUTOFF_MAX_MINUTES } from '../constants/waitlist-cutoff.constants.js';
import { ApiProperty } from '@nestjs/swagger';
import {
  OptionalContact,
  OptionalLocationPhone,
} from '../decorators/contact-field.decorator.js';
import { OptionalGoogleReviewUrl } from '../decorators/optional-google-review-url.decorator.js';
import { OptionalYandexReviewUrl } from '../decorators/optional-yandex-review-url.decorator.js';
import {
  AnyStaffRule,
  BookingVisibility,
  BusinessType,
  LocationFeature,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Max,
  Min,
} from 'class-validator';
import { ADVANCE_BOOKING_WINDOW_MAX_DAYS } from '../constants/booking-window.constants.js';
import { IsIanaTimezone } from '../../../shared/time/decorators/is-iana-timezone.validator.js';

export class CreateLocationDto {
  @ApiProperty({ type: String, maxLength: 255 })
  @IsString()
  @MaxLength(255)
  name: string;

  @ApiProperty({ type: String, maxLength: 2 })
  @IsString()
  @MaxLength(2)
  countryCode: string;

  @ApiProperty({ type: String, maxLength: 3 })
  @IsString()
  @MaxLength(3)
  currency: string;

  @ApiProperty({ type: String, example: 'Europe/Moscow' })
  @IsString()
  @IsIanaTimezone()
  timezone: string;

  @ApiProperty({ enum: BusinessType, required: false, nullable: true })
  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType | null;

  @ApiProperty({
    enum: LocationFeature,
    enumName: 'LocationFeature',
    isArray: true,
    required: false,
    description:
      'PEOPLE or RESOURCES must be on; GROUPS needs PEOPLE (LOCATION_FEATURES_INVALID). Omitted: the preset of the business type.',
  })
  @IsOptional()
  @IsArray()
  @IsEnum(LocationFeature, { each: true })
  features?: LocationFeature[];

  @ApiProperty({ type: String, required: false, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @ApiProperty({ type: String, required: false, maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine?: string;

  @OptionalLocationPhone()
  phone?: string | null;

  @OptionalContact()
  instagram?: string | null;

  @OptionalContact()
  telegram?: string | null;

  @OptionalContact()
  whatsapp?: string | null;

  @OptionalContact()
  website?: string | null;

  @OptionalGoogleReviewUrl()
  googleReviewUrl?: string | null;

  @OptionalYandexReviewUrl()
  yandexReviewUrl?: string | null;

  @ApiProperty({ type: Boolean, default: true, required: false })
  @IsOptional()
  @IsBoolean()
  reviewsEnabled?: boolean;

  @ApiProperty({
    type: Number,
    default: 90,
    required: false,
    minimum: 1,
    maximum: ADVANCE_BOOKING_WINDOW_MAX_DAYS,
    description:
      'How many days ahead clients can book online, today included (the booking page offers 7, 15, 30, 60, 90, 180 and 365).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ADVANCE_BOOKING_WINDOW_MAX_DAYS)
  advanceBookingWindowDays?: number;

  @ApiProperty({ type: Number, default: 30, required: false })
  @IsOptional()
  @IsInt()
  @Min(5)
  slotIntervalMinutes?: number;

  @ApiProperty({ type: Number, default: 0, required: false })
  @IsOptional()
  @IsInt()
  @Min(0)
  minimumBookingNoticeMinutes?: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: WAITLIST_CUTOFF_MAX_MINUTES,
    default: 120,
    required: false,
    description:
      'How long before a group session its waitlist stops booking guests by itself; from then on free seats are open to everyone',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(WAITLIST_CUTOFF_MAX_MINUTES)
  waitlistCutoffMinutes?: number;

  @ApiProperty({
    enum: BookingVisibility,
    default: BookingVisibility.PUBLIC,
    required: false,
  })
  @IsOptional()
  @IsEnum(BookingVisibility)
  bookingVisibility?: BookingVisibility;

  @ApiProperty({ type: Boolean, default: false, required: false })
  @IsOptional()
  @IsBoolean()
  isBookingConfirmationRequired?: boolean;

  @ApiProperty({ type: Boolean, default: true, required: false })
  @IsOptional()
  @IsBoolean()
  anyStaffEnabled?: boolean;

  @ApiProperty({
    enum: AnyStaffRule,
    enumName: 'AnyStaffRule',
    default: AnyStaffRule.CHEAPER_AND_FREER,
    required: false,
  })
  @IsOptional()
  @IsEnum(AnyStaffRule)
  anyStaffRule?: AnyStaffRule;
}
