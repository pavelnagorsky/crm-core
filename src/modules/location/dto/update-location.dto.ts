import { WAITLIST_CUTOFF_MAX_MINUTES } from '../constants/waitlist-cutoff.constants.js';
import { ApiProperty } from '@nestjs/swagger';
import {
  OptionalContact,
  OptionalLocationPhone,
} from '../decorators/contact-field.decorator.js';
import { OptionalLocationBookingSlug } from '../decorators/optional-booking-slug.decorator.js';
import { OptionalGoogleReviewUrl } from '../decorators/optional-google-review-url.decorator.js';
import { OptionalYandexReviewUrl } from '../decorators/optional-yandex-review-url.decorator.js';
import {
  AnyStaffRule,
  BookingVisibility,
  BusinessType,
  PersonTerm,
  ResourceTerm,
  LocationFeature,
} from '@prisma/client';
import { PaymentTrackingMode } from '../enums/payment-tracking-mode.enum.js';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Max,
  Min,
} from 'class-validator';
import {
  ADVANCE_BOOKING_WINDOW_MAX_DAYS,
  CLIENT_CHANGE_NOTICE_OPTIONS,
} from '../constants/booking-window.constants.js';

export class UpdateLocationDto {
  @ApiProperty({ type: String, maxLength: 255, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiProperty({ enum: BusinessType, required: false, nullable: true })
  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType | null;

  @ApiProperty({
    enum: PersonTerm,
    enumName: 'PersonTerm',
    required: false,
    nullable: true,
    description:
      'Own word for people in booking texts; null: by the business type',
  })
  @IsOptional()
  @IsEnum(PersonTerm)
  personTerm?: PersonTerm | null;

  @ApiProperty({
    enum: ResourceTerm,
    enumName: 'ResourceTerm',
    required: false,
    nullable: true,
    description:
      'Own word for resources in booking texts; null: by the business type',
  })
  @IsOptional()
  @IsEnum(ResourceTerm)
  resourceTerm?: ResourceTerm | null;

  @ApiProperty({
    enum: LocationFeature,
    enumName: 'LocationFeature',
    isArray: true,
    required: false,
    description:
      'PEOPLE or RESOURCES must be on; GROUPS needs PEOPLE (LOCATION_FEATURES_INVALID). Turning one off with upcoming bookings: 409 LOCATION_FEATURE_IN_USE with { feature, count }.',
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

  @OptionalLocationBookingSlug()
  bookingSlug?: string;

  @OptionalGoogleReviewUrl()
  googleReviewUrl?: string | null;

  @OptionalYandexReviewUrl()
  yandexReviewUrl?: string | null;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  reviewsEnabled?: boolean;

  @ApiProperty({
    type: Number,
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

  @ApiProperty({ type: Number, required: false })
  @IsOptional()
  @IsInt()
  @Min(5)
  slotIntervalMinutes?: number;

  @ApiProperty({ type: Number, required: false })
  @IsOptional()
  @IsInt()
  @Min(0)
  minimumBookingNoticeMinutes?: number;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: WAITLIST_CUTOFF_MAX_MINUTES,
    required: false,
    description:
      'How long before a group session its waitlist stops booking guests by itself; from then on free seats are open to everyone',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(WAITLIST_CUTOFF_MAX_MINUTES)
  waitlistCutoffMinutes?: number;

  @ApiProperty({ enum: BookingVisibility, required: false })
  @IsOptional()
  @IsEnum(BookingVisibility)
  bookingVisibility?: BookingVisibility;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  isBookingConfirmationRequired?: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Guests may move and cancel the booking online',
  })
  @IsOptional()
  @IsBoolean()
  clientChangesEnabled?: boolean;

  @ApiProperty({
    type: Number,
    enum: CLIENT_CHANGE_NOTICE_OPTIONS,
    required: false,
    description:
      'Minutes before the visit when guest changes close; 0: until the visit starts',
  })
  @IsOptional()
  @IsIn(CLIENT_CHANGE_NOTICE_OPTIONS)
  clientChangeNoticeMinutes?: number;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  anyStaffEnabled?: boolean;

  @ApiProperty({
    enum: AnyStaffRule,
    enumName: 'AnyStaffRule',
    required: false,
  })
  @IsOptional()
  @IsEnum(AnyStaffRule)
  anyStaffRule?: AnyStaffRule;

  @ApiProperty({
    enum: PaymentTrackingMode,
    enumName: 'PaymentTrackingMode',
    required: false,
    description:
      'MANUAL: cash and card are marked by hand; visits and sales from paymentTrackingSince show where the payment method is not marked, which helps to reconcile the cash register. Every completed visit and sale is paid either way: a missing mark is never a debt and blocks nothing. DISABLED: cash and card are not marked (409 PAYMENT_TRACKING_DISABLED); certificates and certificate refunds still work. Switching DISABLED -> MANUAL sets paymentTrackingSince to now; MANUAL -> DISABLED keeps it.',
  })
  @IsOptional()
  @IsEnum(PaymentTrackingMode)
  paymentTrackingMode?: PaymentTrackingMode;
}
