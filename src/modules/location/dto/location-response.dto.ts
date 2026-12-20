import { ApiProperty } from '@nestjs/swagger';
import {
  AnyStaffRule,
  BookingVisibility,
  BusinessType,
  Location,
  LocationFeature,
  PersonTerm,
  ResourceTerm,
} from '@prisma/client';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CLIENT_CHANGE_NOTICE_OPTIONS } from '../constants/booking-window.constants.js';
import { locationCoordinatesPending } from '../rules/location-geocode-query.js';
import { PaymentTrackingMode } from '../enums/payment-tracking-mode.enum.js';
import { LocationTermsDto } from '../terms/dto/location-terms.dto.js';
import { locationTerms } from '../terms/rules/location-terms.rules.js';

export class LocationResponseDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  brandId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String })
  countryCode: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: String })
  timezone: string;

  @ApiProperty({ enum: BusinessType, nullable: true })
  businessType: BusinessType | null;

  @ApiProperty({
    enum: LocationFeature,
    enumName: 'LocationFeature',
    isArray: true,
  })
  features: LocationFeature[];

  @ApiProperty({
    enum: PersonTerm,
    enumName: 'PersonTerm',
    nullable: true,
    description: 'Own word for people; null: by the business type',
  })
  personTerm: PersonTerm | null;

  @ApiProperty({
    enum: ResourceTerm,
    enumName: 'ResourceTerm',
    nullable: true,
    description: 'Own word for resources; null: by the business type',
  })
  resourceTerm: ResourceTerm | null;

  @ApiProperty({
    type: () => LocationTermsDto,
    description: 'The words in effect',
  })
  terms: LocationTermsDto;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({ type: String, nullable: true })
  instagram: string | null;

  @ApiProperty({ type: String, nullable: true })
  telegram: string | null;

  @ApiProperty({ type: String, nullable: true })
  whatsapp: string | null;

  @ApiProperty({ type: String, nullable: true })
  website: string | null;

  @ApiProperty({
    type: String,
    description: 'Address of the branch booking page inside the brand',
  })
  bookingSlug: string;

  @ApiProperty({ type: Number, nullable: true })
  latitude: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude: number | null;

  @ApiProperty({
    type: Boolean,
    description:
      'The branch has an address and its coordinates are not looked up yet (or for another address): the map shows the branch a little later',
  })
  coordinatesPending: boolean;

  @ApiProperty({ type: String, nullable: true })
  googleReviewUrl: string | null;

  @ApiProperty({ type: String, nullable: true })
  yandexReviewUrl: string | null;

  @ApiProperty({ type: Boolean })
  reviewsEnabled: boolean;

  @ApiProperty({ type: Number })
  advanceBookingWindowDays: number;

  @ApiProperty({ type: Number })
  slotIntervalMinutes: number;

  @ApiProperty({ type: Number })
  minimumBookingNoticeMinutes: number;

  @ApiProperty({
    type: Number,
    description:
      'How long before a group session its waitlist stops booking guests by itself',
  })
  waitlistCutoffMinutes: number;

  @ApiProperty({ enum: BookingVisibility })
  bookingVisibility: BookingVisibility;

  @ApiProperty({ type: Boolean })
  isBookingConfirmationRequired: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'Guests may move and cancel the booking online',
  })
  clientChangesEnabled: boolean;

  @ApiProperty({
    type: Number,
    enum: CLIENT_CHANGE_NOTICE_OPTIONS,
    description:
      'Minutes before the visit when guest changes close; 0: until the visit starts',
  })
  clientChangeNoticeMinutes: number;

  @ApiProperty({ type: Boolean })
  anyStaffEnabled: boolean;

  @ApiProperty({ enum: AnyStaffRule, enumName: 'AnyStaffRule' })
  anyStaffRule: AnyStaffRule;

  @ApiPrice({
    description:
      'Step a surcharged price rounds to: 0.01, 0.10, 0.50, 1.00, 5.00 or 10.00. 0.01 means no rounding.',
  })
  priceRoundingStep: string;

  @ApiProperty({
    enum: PaymentTrackingMode,
    enumName: 'PaymentTrackingMode',
    description:
      'MANUAL: payments are marked by hand. DISABLED: payments are not tracked.',
  })
  paymentTrackingMode: PaymentTrackingMode;

  @ApiProperty({
    type: Date,
    description:
      'Visits (by start) and sales (by date) from this moment are tracked. Not used while DISABLED.',
  })
  paymentTrackingSince: Date;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date })
  updatedAt: Date;

  static fromEntity(
    location: Location,
    geocoderEnabled: boolean,
  ): LocationResponseDto {
    const dto = new LocationResponseDto();
    dto.id = location.id;
    dto.brandId = location.brandId;
    dto.name = location.name;
    dto.countryCode = location.countryCode;
    dto.currency = location.currency;
    dto.timezone = location.timezone;
    dto.businessType = location.businessType;
    dto.features = location.features;
    dto.personTerm = location.personTerm;
    dto.resourceTerm = location.resourceTerm;
    dto.terms = LocationTermsDto.from(locationTerms(location));
    dto.city = location.city;
    dto.addressLine = location.addressLine;
    dto.phone = location.phone;
    dto.instagram = location.instagram;
    dto.telegram = location.telegram;
    dto.whatsapp = location.whatsapp;
    dto.website = location.website;
    dto.bookingSlug = location.bookingSlug;
    dto.latitude = location.latitude?.toNumber() ?? null;
    dto.longitude = location.longitude?.toNumber() ?? null;
    dto.coordinatesPending =
      geocoderEnabled && locationCoordinatesPending(location);
    dto.googleReviewUrl = location.googleReviewUrl;
    dto.yandexReviewUrl = location.yandexReviewUrl;
    dto.reviewsEnabled = location.reviewsEnabled;
    dto.advanceBookingWindowDays = location.advanceBookingWindowDays;
    dto.slotIntervalMinutes = location.slotIntervalMinutes;
    dto.minimumBookingNoticeMinutes = location.minimumBookingNoticeMinutes;
    dto.waitlistCutoffMinutes = location.waitlistCutoffMinutes;
    dto.bookingVisibility = location.bookingVisibility;
    dto.isBookingConfirmationRequired = location.isBookingConfirmationRequired;
    dto.clientChangesEnabled = location.clientChangesEnabled;
    dto.clientChangeNoticeMinutes = location.clientChangeNoticeMinutes;
    dto.anyStaffEnabled = location.anyStaffEnabled;
    dto.anyStaffRule = location.anyStaffRule;
    dto.priceRoundingStep = MoneyUtils.format(location.priceRoundingStep);
    dto.paymentTrackingMode = location.paymentTrackingMode;
    dto.paymentTrackingSince = location.paymentTrackingSince;
    dto.createdAt = location.createdAt;
    dto.updatedAt = location.updatedAt;
    return dto;
  }
}
